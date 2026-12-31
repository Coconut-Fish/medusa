import {
  MedusaError,
  Modules,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"
import {
  createCipheriv,
  createSign,
  createVerify,
  generateKeyPairSync,
} from "node:crypto"

import { WechatPayProviderService } from "../wechat-pay-provider"
import { WechatPaySessionData } from "../../types"
import { newNonce } from "../../utils/signature"
import { sessionIdFromTradeNo } from "../../utils/trade-no"

// The canonical 26 character ULID from the ulid specification.
const ULID = "01ARZ3NDEKTSV4RRFFQ69G5FAV"
const SESSION_ID = `payses_${ULID}`
const API_V3_KEY = "0123456789abcdef0123456789abcdef"
const PLATFORM_SERIAL = "PUB_KEY_ID_TEST"

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
})

const privateKeyPem = privateKey
  .export({ type: "pkcs8", format: "pem" })
  .toString()
const publicKeyPem = publicKey
  .export({ type: "spki", format: "pem" })
  .toString()

const buildSessionData = (overrides: Record<string, unknown> = {}) => ({
  session_id: SESSION_ID,
  out_trade_no: `${ULID}00`,
  attempt: 0,
  scene: "native",
  description: "Order",
  amount: 12.34,
  amount_fen: 1234,
  currency_code: "cny",
  ...overrides,
})

describe("WechatPayProviderService", () => {
  const paymentModuleMock = {
    retrievePaymentSession: jest.fn(),
  }

  const container = {
    logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
    resolve: (key: string) =>
      key === Modules.PAYMENT ? paymentModuleMock : {},
  }

  const options = {
    appId: "wx8888888888888888",
    mchid: "1900000001",
    merchantSerialNo: "MERCHANT_SERIAL",
    privateKey: privateKeyPem,
    apiV3Key: API_V3_KEY,
    platformPublicKey: publicKeyPem,
    platformSerialNo: PLATFORM_SERIAL,
    notifyUrl: "https://store.example.com/hooks/payment/wechat-pay_wechat",
    description: "Test store order",
  }

  const clientMock = {
    request: jest.fn(),
  }

  let service: WechatPayProviderService

  beforeEach(() => {
    jest.clearAllMocks()
    service = new WechatPayProviderService(container as any, options)
    ;(service as any).client_ = clientMock
  })

  describe("validateOptions", () => {
    it.each([
      "appId",
      "mchid",
      "merchantSerialNo",
      "privateKey",
      "apiV3Key",
      "platformPublicKey",
      "platformSerialNo",
      "notifyUrl",
    ])("throws when %s is missing", (key) => {
      expect(() =>
        WechatPayProviderService.validateOptions({
          ...options,
          [key]: undefined,
        })
      ).toThrow(MedusaError)
    })

    it("throws when the apiV3Key doesn't have 32 characters", () => {
      expect(() =>
        WechatPayProviderService.validateOptions({
          ...options,
          apiV3Key: "short-key",
        })
      ).toThrow(/32 character/)
    })

    it("passes with the required options", () => {
      expect(() =>
        WechatPayProviderService.validateOptions(options)
      ).not.toThrow()
    })

    it("throws for unsupported scenes", () => {
      expect(() =>
        WechatPayProviderService.validateOptions({
          ...options,
          defaultScene: "qrcode",
        })
      ).toThrow(MedusaError)
      expect(() =>
        WechatPayProviderService.validateOptions({
          ...options,
          scenes: ["native", "qrcode"],
        })
      ).toThrow(MedusaError)
    })
  })

  describe("initiatePayment", () => {
    it("creates a native payment with a QR code url", async () => {
      clientMock.request.mockResolvedValue({
        code_url: "weixin://wxpay/bizpayurl?pr=xyz",
      })

      const { id, data, status } = await service.initiatePayment({
        data: { session_id: SESSION_ID },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(id).toBe(SESSION_ID)
      expect(status).toBe(PaymentSessionStatus.PENDING)
      expect(data!.code_url).toBe("weixin://wxpay/bizpayurl?pr=xyz")
      expect(sessionIdFromTradeNo(data!.out_trade_no as string)).toBe(
        SESSION_ID
      )
      expect(data!.attempt).toBe(0)
      expect(data!.scene).toBe("native")
      expect(data!.description).toBe(options.description)
      expect(data!.amount_fen).toBe(1234)

      const [method, path, body] = clientMock.request.mock.calls[0]
      expect(method).toBe("POST")
      expect(path).toBe("/v3/pay/transactions/native")
      expect(body).toMatchObject({
        appid: options.appId,
        mchid: options.mchid,
        notify_url: options.notifyUrl,
        out_trade_no: data!.out_trade_no,
        amount: { total: 1234, currency: "CNY" },
      })
    })

    it("creates an h5 payment with the customer's ip", async () => {
      clientMock.request.mockResolvedValue({ h5_url: "https://wx.tenpay.com" })

      const { data } = await service.initiatePayment({
        data: {
          session_id: SESSION_ID,
          scene: "h5",
          client_ip: "127.0.0.1",
        },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(data!.h5_url).toBe("https://wx.tenpay.com")
      const [, , body] = clientMock.request.mock.calls[0]
      expect(body.scene_info).toEqual({
        payer_client_ip: "127.0.0.1",
        h5_info: { type: "Wap" },
      })
    })

    it("throws for an h5 payment without the customer's ip", async () => {
      await expect(
        service.initiatePayment({
          data: { session_id: SESSION_ID, scene: "h5" },
          amount: 12.34,
          currency_code: "cny",
        } as any)
      ).rejects.toThrow(/client_ip/)
    })

    it("creates a jsapi payment with verifiable payment params", async () => {
      clientMock.request.mockResolvedValue({ prepay_id: "prepay_123" })

      const { data } = await service.initiatePayment({
        data: {
          session_id: SESSION_ID,
          scene: "jsapi",
          openid: "openid_123",
        },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      const [, , body] = clientMock.request.mock.calls[0]
      expect(body.payer).toEqual({ openid: "openid_123" })

      const payParams = data!.pay_params as WechatPaySessionData["pay_params"]
      expect(payParams!.package).toBe("prepay_id=prepay_123")
      expect(payParams!.signType).toBe("RSA")

      const message = [
        options.appId,
        payParams!.timeStamp,
        payParams!.nonceStr,
        payParams!.package,
        "",
      ].join("\n")
      expect(
        createVerify("RSA-SHA256")
          .update(message)
          .verify(publicKeyPem, payParams!.paySign, "base64")
      ).toBe(true)
    })

    it("throws for a jsapi payment without an openid", async () => {
      await expect(
        service.initiatePayment({
          data: { session_id: SESSION_ID, scene: "jsapi" },
          amount: 12.34,
          currency_code: "cny",
        } as any)
      ).rejects.toThrow(/openid/)
    })

    it("creates an app payment", async () => {
      clientMock.request.mockResolvedValue({ prepay_id: "prepay_123" })

      const { data } = await service.initiatePayment({
        data: { session_id: SESSION_ID, scene: "app" },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      const appParams = data!.app_params as WechatPaySessionData["app_params"]
      expect(appParams!.package).toBe("prepay_id=prepay_123")
    })

    it("overrides the storefront-provided provider keys", async () => {
      clientMock.request.mockResolvedValue({
        code_url: "weixin://wxpay/bizpayurl?pr=xyz",
      })

      const { data } = await service.initiatePayment({
        data: {
          session_id: SESSION_ID,
          out_trade_no: "forged_trade_no",
          amount_fen: 1,
          attempt: 42,
        },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(data!.out_trade_no).not.toBe("forged_trade_no")
      expect(data!.amount_fen).toBe(1234)
      expect(data!.attempt).toBe(0)
    })

    it("throws for a scene outside the enabled scenes", async () => {
      const restricted = new WechatPayProviderService(container as any, {
        ...options,
        scenes: ["native"],
      })
      ;(restricted as any).client_ = clientMock

      await expect(
        restricted.initiatePayment({
          data: { session_id: SESSION_ID, scene: "app" },
          amount: 12.34,
          currency_code: "cny",
        } as any)
      ).rejects.toThrow(/not enabled/)
    })

    it("throws for a non-CNY payment", async () => {
      await expect(
        service.initiatePayment({
          data: { session_id: SESSION_ID },
          amount: 12.34,
          currency_code: "usd",
        } as any)
      ).rejects.toThrow(/CNY/)
    })
  })

  describe("authorizePayment", () => {
    it.each([
      ["SUCCESS", PaymentSessionStatus.CAPTURED],
      ["REFUND", PaymentSessionStatus.CAPTURED],
      ["NOTPAY", PaymentSessionStatus.PENDING_AUTHORIZATION],
      ["USERPAYING", PaymentSessionStatus.PENDING_AUTHORIZATION],
      ["NOTEXIST", PaymentSessionStatus.PENDING_AUTHORIZATION],
      ["CLOSED", PaymentSessionStatus.ERROR],
      ["REVOKED", PaymentSessionStatus.ERROR],
      ["PAYERROR", PaymentSessionStatus.ERROR],
    ])("maps trade state %s to %s", async (tradeState, status) => {
      clientMock.request.mockResolvedValue({
        trade_state: tradeState,
        transaction_id: "txn_123",
        amount: { total: 1234 },
      })

      const { data, status: returned } = await service.authorizePayment({
        data: buildSessionData(),
      } as any)

      expect(returned).toBe(status)
      expect(data!.transaction_id).toBe("txn_123")
      expect(data!.trade_state).toBe(tradeState)
      expect(clientMock.request).toHaveBeenCalledWith(
        "GET",
        `/v3/pay/transactions/out-trade-no/${ULID}00?mchid=${options.mchid}`
      )
    })

    it("throws when the paid amount does not match the session", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "SUCCESS",
        amount: { total: 9999 },
      })

      await expect(
        service.authorizePayment({ data: buildSessionData() } as any)
      ).rejects.toThrow(/does not match/)
    })
  })

  describe("getPaymentStatus", () => {
    it("returns the mapped trade state", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "SUCCESS",
        amount: { total: 1234 },
      })

      const { status } = await service.getPaymentStatus({
        data: buildSessionData(),
      } as any)

      expect(status).toBe(PaymentSessionStatus.CAPTURED)
    })
  })

  describe("updatePayment", () => {
    it("only queries the trade when the amount is unchanged", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "NOTPAY",
        amount: { total: 1234 },
      })

      const { status } = await service.updatePayment({
        data: buildSessionData(),
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(status).toBe(PaymentSessionStatus.PENDING_AUTHORIZATION)
      expect(clientMock.request).toHaveBeenCalledTimes(1)
    })

    it("recreates the trade when the amount changes", async () => {
      clientMock.request.mockImplementation((method: string, path: string) => {
        if (path.endsWith(`out-trade-no/${ULID}00?mchid=${options.mchid}`)) {
          return Promise.resolve({
            trade_state: "NOTPAY",
            amount: { total: 1234 },
          })
        }
        if (path.endsWith("/close")) {
          return Promise.resolve({})
        }
        return Promise.resolve({
          code_url: "weixin://wxpay/new",
        })
      })

      const { data, status } = await service.updatePayment({
        data: buildSessionData({ code_url: "weixin://wxpay/old" }),
        amount: 99.99,
        currency_code: "cny",
      } as any)

      expect(status).toBe(PaymentSessionStatus.PENDING)
      expect(data!.attempt).toBe(1)
      expect((data!.out_trade_no as string).endsWith("01")).toBe(true)
      expect(data!.amount_fen).toBe(9999)
      expect(data!.code_url).toBe("weixin://wxpay/new")
      expect(clientMock.request).toHaveBeenCalledWith(
        "POST",
        `/v3/pay/transactions/out-trade-no/${ULID}00/close`,
        { mchid: options.mchid }
      )
    })

    it("throws when the trade was already paid", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "SUCCESS",
        amount: { total: 1234 },
      })

      await expect(
        service.updatePayment({
          data: buildSessionData(),
          amount: 99.99,
          currency_code: "cny",
        } as any)
      ).rejects.toThrow(MedusaError)
    })
  })

  describe("deletePayment", () => {
    it("closes an unpaid trade", async () => {
      clientMock.request.mockImplementation((method: string, path: string) => {
        if (path.includes("out-trade-no") && !path.endsWith("/close")) {
          return Promise.resolve({
            trade_state: "NOTPAY",
            amount: { total: 1234 },
          })
        }
        return Promise.resolve({})
      })

      const { data } = await service.deletePayment({
        data: buildSessionData(),
      } as any)

      expect(data!.out_trade_no).toBe(`${ULID}00`)
      expect(clientMock.request).toHaveBeenCalledWith(
        "POST",
        `/v3/pay/transactions/out-trade-no/${ULID}00/close`,
        { mchid: options.mchid }
      )
    })

    it("returns the data untouched when no trade was created", async () => {
      // The payment module deletes the session with the raw initiation data
      // when persisting it fails, which doesn't hold the trade number yet.
      const data = { session_id: SESSION_ID, scene: "native" }

      const result = await service.deletePayment({ data } as any)

      expect(result).toEqual({ data })
      expect(clientMock.request).not.toHaveBeenCalled()
    })

    it("skips closing a trade that was never created", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "NOTEXIST",
      })

      await service.deletePayment({ data: buildSessionData() } as any)

      expect(clientMock.request).toHaveBeenCalledTimes(1)
    })

    it("throws with the already-paid code when the trade was paid", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "SUCCESS",
        amount: { total: 1234 },
      })

      await expect(
        service.deletePayment({ data: buildSessionData() } as any)
      ).rejects.toMatchObject({
        type: MedusaError.Types.NOT_ALLOWED,
        code: MedusaError.Codes.PAYMENT_SESSION_ALREADY_PAID,
      })
    })
  })

  describe("cancelPayment", () => {
    it("throws when the trade was paid", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "SUCCESS",
        amount: { total: 1234 },
      })

      await expect(
        service.cancelPayment({ data: buildSessionData() } as any)
      ).rejects.toThrow(/refund/)
    })

    it("closes an unpaid trade and tolerates an already-closed one", async () => {
      clientMock.request.mockImplementation((method: string, path: string) => {
        if (path.includes("out-trade-no") && !path.endsWith("/close")) {
          return Promise.resolve({
            trade_state: "NOTPAY",
            amount: { total: 1234 },
          })
        }
        const error = new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "order closed",
          "ORDER_CLOSED"
        )
        return Promise.reject(error)
      })

      await expect(
        service.cancelPayment({ data: buildSessionData() } as any)
      ).resolves.toBeDefined()
    })
  })

  describe("capturePayment", () => {
    it("throws when the trade has not been paid", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "NOTPAY",
        amount: { total: 1234 },
      })

      await expect(
        service.capturePayment({ data: buildSessionData() } as any)
      ).rejects.toThrow(/has not been paid/)
    })

    it("confirms a paid trade", async () => {
      clientMock.request.mockResolvedValue({
        trade_state: "SUCCESS",
        transaction_id: "txn_123",
        amount: { total: 1234 },
      })

      const { data } = await service.capturePayment({
        data: buildSessionData(),
      } as any)

      expect(data!.trade_state).toBe("SUCCESS")
    })
  })

  describe("refundPayment", () => {
    it("throws without an idempotency key", async () => {
      await expect(
        service.refundPayment({
          data: buildSessionData(),
          amount: 5,
          context: {},
        } as any)
      ).rejects.toThrow(/idempotency key/)
    })

    it("refunds with the idempotency key as the refund number", async () => {
      clientMock.request.mockResolvedValue({
        refund_id: "refund_123",
        status: "PROCESSING",
      })

      const { data } = await service.refundPayment({
        data: buildSessionData(),
        amount: 5,
        context: { idempotency_key: "ref_123" },
      } as any)

      expect(clientMock.request).toHaveBeenCalledWith(
        "POST",
        "/v3/refund/domestic/refunds",
        {
          out_trade_no: `${ULID}00`,
          out_refund_no: "ref_123",
          amount: { refund: 500, total: 1234, currency: "CNY" },
        }
      )
      expect(data!.last_refund).toMatchObject({
        out_refund_no: "ref_123",
        refund_fen: 500,
        refund_id: "refund_123",
        status: "PROCESSING",
      })
    })
  })

  describe("getWebhookActionAndData", () => {
    const buildNotification = ({
      eventType = "TRANSACTION.SUCCESS",
      transaction = {
        out_trade_no: `${ULID}00`,
        trade_state: "SUCCESS",
        amount: { payer_total: 1234, total: 1234 },
      },
    } = {}) => {
      const nonce = newNonce()
      const cipher = createCipheriv(
        "aes-256-gcm",
        Buffer.from(API_V3_KEY, "utf8"),
        nonce
      )
      cipher.setAAD(Buffer.from("transaction", "utf8"))
      const ciphertext = Buffer.concat([
        cipher.update(JSON.stringify(transaction), "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64")

      return JSON.stringify({
        event_type: eventType,
        resource: {
          ciphertext,
          nonce,
          associated_data: "transaction",
        },
      })
    }

    const buildPayload = (
      body: string,
      headers: Record<string, unknown> = {}
    ) => {
      const timestamp = String(Math.floor(Date.now() / 1000))
      const nonce = newNonce()
      const signature = createSign("RSA-SHA256")
        .update([timestamp, nonce, body, ""].join("\n"))
        .sign(privateKey, "base64")

      return {
        data: JSON.parse(body),
        rawData: body,
        headers: {
          "wechatpay-signature": signature,
          "wechatpay-timestamp": timestamp,
          "wechatpay-nonce": nonce,
          "wechatpay-serial": PLATFORM_SERIAL,
          ...headers,
        },
      }
    }

    it("returns captured for a successful transaction", async () => {
      const body = buildNotification()
      const { action, data } = await service.getWebhookActionAndData(
        buildPayload(body)
      )

      expect(action).toBe(PaymentActions.SUCCESSFUL)
      expect(data).toEqual({ session_id: SESSION_ID, amount: 12.34 })
    })

    it.each([
      ["missing signature", { "wechatpay-signature": undefined }],
      ["missing timestamp", { "wechatpay-timestamp": undefined }],
      ["missing nonce", { "wechatpay-nonce": undefined }],
      ["unknown serial", { "wechatpay-serial": "OTHER_SERIAL" }],
      [
        "stale timestamp",
        {
          "wechatpay-timestamp": String(Math.floor(Date.now() / 1000) - 600),
        },
      ],
    ])("throws for %s", async (_label, headers) => {
      const body = buildNotification()

      // Rebuild the payload with custom headers.
      const timestamp = String(Math.floor(Date.now() / 1000))
      const nonce = newNonce()
      const signature = createSign("RSA-SHA256")
        .update([timestamp, nonce, body, ""].join("\n"))
        .sign(privateKey, "base64")

      await expect(
        service.getWebhookActionAndData({
          data: JSON.parse(body),
          rawData: body,
          headers: {
            "wechatpay-signature": signature,
            "wechatpay-timestamp": timestamp,
            "wechatpay-nonce": nonce,
            "wechatpay-serial": PLATFORM_SERIAL,
            ...headers,
          },
        })
      ).rejects.toMatchObject({ type: MedusaError.Types.UNAUTHORIZED })
    })

    it("throws for an invalid signature", async () => {
      const body = buildNotification()
      const timestamp = String(Math.floor(Date.now() / 1000))
      const nonce = newNonce()

      await expect(
        service.getWebhookActionAndData({
          data: JSON.parse(body),
          rawData: body,
          headers: {
            "wechatpay-signature": "invalid",
            "wechatpay-timestamp": timestamp,
            "wechatpay-nonce": nonce,
            "wechatpay-serial": PLATFORM_SERIAL,
          },
        })
      ).rejects.toMatchObject({ type: MedusaError.Types.UNAUTHORIZED })
    })

    it("drops an already-processed payment", async () => {
      paymentModuleMock.retrievePaymentSession.mockResolvedValue({
        id: SESSION_ID,
        status: PaymentSessionStatus.AUTHORIZED,
        authorized_at: new Date(),
        payment: { id: "pay_123" },
      })

      const { action } = await service.getWebhookActionAndData(
        buildPayload(buildNotification())
      )

      expect(action).toBe(PaymentActions.NOT_SUPPORTED)
    })

    it("returns not supported for refund notifications", async () => {
      const { action } = await service.getWebhookActionAndData(
        buildPayload(buildNotification({ eventType: "REFUND.SUCCESS" }))
      )

      expect(action).toBe(PaymentActions.NOT_SUPPORTED)
    })
  })
})
