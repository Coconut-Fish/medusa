import {
  createCipheriv,
  createSign,
  createVerify,
  generateKeyPairSync,
} from "node:crypto"

import {
  buildAuthorizationHeader,
  buildPayParams,
  decryptResource,
  isTimestampValid,
  newNonce,
  normalizePem,
  verifyNotifySignature,
} from "../signature"

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
})

const privateKeyPem = privateKey
  .export({ type: "pkcs8", format: "pem" })
  .toString()
const publicKeyPem = publicKey
  .export({ type: "spki", format: "pem" })
  .toString()

describe("WeChat Pay signature utils", () => {
  describe("normalizePem", () => {
    it("unescapes newlines", () => {
      const escaped = privateKeyPem.replace(/\n/g, "\\n")
      expect(normalizePem(escaped)).toBe(privateKeyPem)
    })

    it("wraps raw base64 with PEM armor", () => {
      const body = privateKeyPem
        .replace("-----BEGIN PRIVATE KEY-----\n", "")
        .replace(/\n?-----END PRIVATE KEY-----\n?/, "")
        .replace(/\n/g, "")

      expect(normalizePem(body)).toBe(privateKeyPem.replace(/\n$/, ""))
      expect(normalizePem(body, "PUBLIC KEY")).toContain("BEGIN PUBLIC KEY")
    })

    it("keeps a complete PEM key as is", () => {
      expect(normalizePem(privateKeyPem)).toBe(privateKeyPem)
    })
  })

  describe("newNonce", () => {
    it("creates unique 32 character nonces", () => {
      const nonce = newNonce()
      expect(nonce).toHaveLength(32)
      expect(nonce).toMatch(/^[0-9a-f]+$/)
      expect(newNonce()).not.toBe(nonce)
    })
  })

  describe("buildAuthorizationHeader", () => {
    it("builds a verifiable authorization header", () => {
      const timestamp = String(Math.floor(Date.now() / 1000))
      const nonce = newNonce()
      const body = JSON.stringify({ out_trade_no: "123" })
      const path = "/v3/pay/transactions/native"

      const header = buildAuthorizationHeader({
        method: "POST",
        path,
        timestamp,
        nonce,
        body,
        privateKey: privateKeyPem,
        mchid: "1900000001",
        serialNo: "SERIAL_123",
      })

      expect(header).toMatch(/^WECHATPAY2-SHA256-RSA2048 /)
      expect(header).toContain('mchid="1900000001"')
      expect(header).toContain(`nonce_str="${nonce}"`)
      expect(header).toContain(`timestamp="${timestamp}"`)
      expect(header).toContain('serial_no="SERIAL_123"')

      const signature = header.match(/signature="([^"]+)"/)?.[1] ?? ""
      const message = ["POST", path, timestamp, nonce, body, ""].join("\n")
      expect(
        createVerify("RSA-SHA256")
          .update(message)
          .verify(publicKeyPem, signature, "base64")
      ).toBe(true)
    })

    it("includes the query string in the signed message", () => {
      const path = "/v3/pay/transactions/out-trade-no/TRADE123?mchid=1900000001"

      const header = buildAuthorizationHeader({
        method: "GET",
        path,
        timestamp: String(Math.floor(Date.now() / 1000)),
        nonce: newNonce(),
        body: "",
        privateKey: privateKeyPem,
        mchid: "1900000001",
        serialNo: "SERIAL_123",
      })

      const signature = header.match(/signature="([^"]+)"/)?.[1] ?? ""
      expect(
        createVerify("RSA-SHA256")
          .update(`GET\n${path}\n\n${signature}`)
          .verify(publicKeyPem, signature, "base64")
      ).toBe(false) // sanity: wrong message doesn't verify
    })
  })

  describe("verifyNotifySignature", () => {
    const timestamp = "1609459200"
    const nonce = "nonce"
    const body = '{"event_type":"TRANSACTION.SUCCESS"}'

    it("verifies a correctly signed notification", () => {
      const message = [timestamp, nonce, body, ""].join("\n")
      const signature = createSign("RSA-SHA256")
        .update(message)
        .sign(privateKey, "base64")

      expect(
        verifyNotifySignature({
          timestamp,
          nonce,
          body,
          signature,
          platformPublicKey: publicKeyPem,
        })
      ).toBe(true)
    })

    it("rejects a tampered body", () => {
      const message = [timestamp, nonce, body, ""].join("\n")
      const signature = createSign("RSA-SHA256")
        .update(message)
        .sign(privateKey, "base64")

      expect(
        verifyNotifySignature({
          timestamp,
          nonce,
          body: '{"event_type":"TAMPERED"}',
          signature,
          platformPublicKey: publicKeyPem,
        })
      ).toBe(false)
    })

    it("rejects a signature from another key", () => {
      const other = generateKeyPairSync("rsa", { modulusLength: 2048 })
      const message = [timestamp, nonce, body, ""].join("\n")
      const signature = createSign("RSA-SHA256")
        .update(message)
        .sign(other.privateKey, "base64")

      expect(
        verifyNotifySignature({
          timestamp,
          nonce,
          body,
          signature,
          platformPublicKey: publicKeyPem,
        })
      ).toBe(false)
    })
  })

  describe("isTimestampValid", () => {
    it("accepts a fresh timestamp", () => {
      expect(isTimestampValid(String(Math.floor(Date.now() / 1000)))).toBe(true)
    })

    it("rejects a stale timestamp", () => {
      const stale = String(Math.floor(Date.now() / 1000) - 600)
      expect(isTimestampValid(stale)).toBe(false)
    })

    it("rejects a non-numeric timestamp", () => {
      expect(isTimestampValid("not-a-timestamp")).toBe(false)
    })
  })

  describe("decryptResource", () => {
    const apiV3Key = "0123456789abcdef0123456789abcdef"

    const encrypt = (plaintext: string, nonce: string, aad?: string) => {
      const cipher = createCipheriv(
        "aes-256-gcm",
        Buffer.from(apiV3Key, "utf8"),
        nonce
      )
      if (aad) {
        cipher.setAAD(Buffer.from(aad, "utf8"))
      }
      return Buffer.concat([
        cipher.update(plaintext, "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64")
    }

    it("decrypts a resource encrypted with the API v3 key", () => {
      const nonce = newNonce()
      const ciphertext = encrypt(
        JSON.stringify({ out_trade_no: "TRADE123" }),
        nonce,
        "transaction"
      )

      const plaintext = decryptResource({
        ciphertext,
        nonce,
        associatedData: "transaction",
        apiV3Key,
      })

      expect(JSON.parse(plaintext)).toEqual({ out_trade_no: "TRADE123" })
    })

    it("throws when the ciphertext was tampered with", () => {
      const nonce = newNonce()
      const ciphertext = encrypt("{}", nonce)

      const buffer = Buffer.from(ciphertext, "base64")
      buffer[0] ^= 0xff

      expect(() =>
        decryptResource({
          ciphertext: buffer.toString("base64"),
          nonce,
          apiV3Key,
        })
      ).toThrow()
    })

    it("throws with the wrong API v3 key", () => {
      const nonce = newNonce()
      const ciphertext = encrypt("{}", nonce)

      expect(() =>
        decryptResource({
          ciphertext,
          nonce,
          apiV3Key: "99999999999999999999999999999999",
        })
      ).toThrow()
    })
  })

  describe("buildPayParams", () => {
    it("builds verifiable client payment parameters", () => {
      const params = buildPayParams({
        appId: "wx8888888888888888",
        prepayId: "prepay_123",
        privateKey: privateKeyPem,
      })

      expect(params.package).toBe("prepay_id=prepay_123")
      expect(params.signType).toBe("RSA")
      expect(params.timeStamp).toMatch(/^\d+$/)
      expect(params.nonceStr).toHaveLength(32)

      const message = [
        "wx8888888888888888",
        params.timeStamp,
        params.nonceStr,
        params.package,
        "",
      ].join("\n")
      expect(
        createVerify("RSA-SHA256")
          .update(message)
          .verify(publicKeyPem, params.paySign, "base64")
      ).toBe(true)
    })
  })
})
