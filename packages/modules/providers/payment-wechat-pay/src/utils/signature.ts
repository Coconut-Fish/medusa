import {
  createDecipheriv,
  createSign,
  createVerify,
  randomUUID,
} from "node:crypto"

// WeChat Pay API v3 signs requests and notifications with RSA-SHA256.
const SIGN_ALGORITHM = "RSA-SHA256"

/**
 * Normalizes a PEM key pasted from a config or environment variable: unescapes
 * `\n` sequences and adds the PEM armor when it's missing.
 * @param key - The raw key material.
 * @param label - The PEM label, `PRIVATE KEY` or `PUBLIC KEY`.
 * @returns The normalized PEM key.
 */
export function normalizePem(
  key: string,
  label: "PRIVATE KEY" | "PUBLIC KEY" = "PRIVATE KEY"
): string {
  let normalized = key.includes("\n") ? key : key.replace(/\\n/g, "\n")

  if (!normalized.includes("-----BEGIN")) {
    const base64 = normalized.replace(/\s/g, "")
    const body = base64.match(/.{1,64}/g)?.join("\n") ?? base64
    normalized = `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----`
  }

  return normalized
}

/**
 * Creates a random nonce string as required by WeChat Pay.
 * @returns A 32 character nonce.
 */
export function newNonce(): string {
  return randomUUID().replace(/-/g, "")
}

/**
 * Builds the `Authorization` header for a WeChat Pay API v3 request.
 * https://developer.weixin.qq.com/docs/mchapi/npm-smart-guide/rules-sign.html
 * @returns The header value, e.g. `WECHATPAY2-SHA256-RSA2048 mchid="..."`.
 */
export function buildAuthorizationHeader({
  method,
  path,
  timestamp,
  nonce,
  body,
  privateKey,
  mchid,
  serialNo,
}: {
  method: string
  /** The path with query string, as sent to the gateway. */
  path: string
  timestamp: string
  nonce: string
  body: string
  privateKey: string
  mchid: string
  serialNo: string
}): string {
  // The signature message is the request parts joined by newlines, with a
  // trailing newline.
  const message = [method, path, timestamp, nonce, body, ""].join("\n")

  const signature = createSign(SIGN_ALGORITHM)
    .update(message)
    .sign(normalizePem(privateKey), "base64")

  return `WECHATPAY2-SHA256-RSA2048 mchid="${mchid}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${serialNo}"`
}

/**
 * Verifies the signature of an async notification against WeChat Pay's
 * platform public key.
 * @returns Whether the signature matches the notification body.
 */
export function verifyNotifySignature({
  timestamp,
  nonce,
  body,
  signature,
  platformPublicKey,
}: {
  timestamp: string
  nonce: string
  body: string
  signature: string
  platformPublicKey: string
}): boolean {
  const message = [timestamp, nonce, body, ""].join("\n")

  return createVerify(SIGN_ALGORITHM)
    .update(message)
    .verify(normalizePem(platformPublicKey, "PUBLIC KEY"), signature, "base64")
}

/**
 * Whether a notification's timestamp is within the replay-protection window.
 * WeChat Pay recommends rejecting notifications older than five minutes.
 * @returns Whether the timestamp is accepted.
 */
export function isTimestampValid(
  timestamp: string,
  windowSeconds = 300
): boolean {
  const parsed = parseInt(timestamp, 10) * 1000
  if (Number.isNaN(parsed)) {
    return false
  }
  return Math.abs(Date.now() - parsed) <= windowSeconds * 1000
}

/**
 * Decrypts a notification's `resource` field, which WeChat Pay encrypts with
 * AES-256-GCM using the merchant's API v3 key.
 * @returns The decrypted plaintext.
 * @throws When the resource can't be authenticated or decrypted.
 */
export function decryptResource({
  ciphertext,
  nonce,
  associatedData,
  apiV3Key,
}: {
  ciphertext: string
  nonce: string
  associatedData?: string
  apiV3Key: string
}): string {
  const buffer = Buffer.from(ciphertext, "base64")
  const authTag = buffer.subarray(buffer.length - 16)
  const encrypted = buffer.subarray(0, buffer.length - 16)

  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(apiV3Key, "utf8"),
    nonce
  )
  decipher.setAuthTag(authTag)
  if (associatedData) {
    decipher.setAAD(Buffer.from(associatedData, "utf8"))
  }

  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    "utf8"
  )
}

/**
 * Builds the parameters a JSAPI or mini program client needs to invoke a
 * payment, including the `paySign` computed with the merchant's private key.
 */
export function buildPayParams({
  appId,
  prepayId,
  privateKey,
}: {
  appId: string
  prepayId: string
  privateKey: string
}): {
  timeStamp: string
  nonceStr: string
  package: string
  signType: "RSA"
  paySign: string
} {
  const timeStamp = String(Math.floor(Date.now() / 1000))
  const nonceStr = newNonce()
  const packageValue = `prepay_id=${prepayId}`

  const message = [appId, timeStamp, nonceStr, packageValue, ""].join("\n")
  const paySign = createSign(SIGN_ALGORITHM)
    .update(message)
    .sign(normalizePem(privateKey), "base64")

  return {
    timeStamp,
    nonceStr,
    package: packageValue,
    signType: "RSA",
    paySign,
  }
}
