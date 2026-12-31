import {
  MedusaError,
  Modules,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"

import { AlipayProviderService } from "../alipay-provider"
import { sessionIdFromTradeNo } from "../../utils/trade-no"

// The canonical 26 character ULID from the ulid specification.
const ULID = "01ARZ3NDEKTSV4RRFFQ69G5FAV"
const SESSION_ID = `payses_${ULID}`

const buildSessionData = (overrides: Record<string, unknown> = {}) => ({
  session_id: SESSION_ID,
  out_trade_no: `${ULID}00`,
  attempt: 0,
  scene: "web",
  subject: "Order",
  amount: 12.34,
  amount_fen: 1234,
  currency_code: "cny",
  ...overrides,
})

const buildNotifyBody = (params: Record<string, string>) =>
  new URLSearchParams(params).toString()

describe("AlipayProviderService", () => {
  const paymentModuleMock = {
    retrievePaymentSession: jest.fn(),
  }

  const container = {
    logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
    resolve: (key: string) =>
      key === Modules.PAYMENT ? paymentModuleMock : {},
  }

  const options = {
    appId: "2021000000000000",
    privateKey: "test-private-key",
    alipayPublicKey: "test-alipay-public-key",
    notifyUrl: "https://store.example.com/hooks/payment/alipay_alipay",
    returnUrl: "https://store.example.com/order/confirmed",
    subject: "Test store order",
  }

  const alipayMock = {
    exec: jest.fn(),
    pageExecute: jest.fn(),
    sdkExecute: jest.fn(),
    checkNotifySign: jest.fn(),
    checkNotifySignV2: jest.fn(),
  }

  let service: AlipayProviderService

  beforeEach(() => {
    jest.clearAllMocks()
    service = new AlipayProviderService(container as any, options)
    ;(service as any).alipay_ = alipayMock
  })

  describe("validateOptions", () => {
    it.each(["appId", "privateKey", "alipayPublicKey", "notifyUrl"])(
      "throws when %s is missing",
      (key) => {
        expect(() =>
          AlipayProviderService.validateOptions({
            ...options,
            [key]: undefined,
          })
        ).toThrow(MedusaError)
      }
    )

    it("passes with the required options", () => {
      expect(() => AlipayProviderService.validateOptions(options)).not.toThrow()
    })

    it("throws for unsupported scenes", () => {
      expect(() =>
        AlipayProviderService.validateOptions({
          ...options,
          defaultScene: "native",
        })
      ).toThrow(MedusaError)
      expect(() =>
        AlipayProviderService.validateOptions({
          ...options,
          scenes: ["web", "native"],
        })
      ).toThrow(MedusaError)
    })

    it("throws for an invalid expireIn", () => {
      expect(() =>
        AlipayProviderService.validateOptions({ ...options, expireIn: 0 })
      ).toThrow(MedusaError)
      expect(() =>
        AlipayProviderService.validateOptions({ ...options, expireIn: 1.5 })
      ).toThrow(MedusaError)
    })
  })

  describe("initiatePayment", () => {
    it.each([
      ["web", "alipay.trade.page.pay"],
      ["wap", "alipay.trade.wap.pay"],
    ])("creates a %s payment with a cashier url", async (scene, method) => {
      alipayMock.pageExecute.mockReturnValue("https://m.alipay.example/pay")

      const { id, data, status } = await service.initiatePayment({
        data: { session_id: SESSION_ID, scene },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(id).toBe(SESSION_ID)
      expect(status).toBe(PaymentSessionStatus.PENDING)
      expect(data!.pay_url).toBe("https://m.alipay.example/pay")
      expect(sessionIdFromTradeNo(data!.out_trade_no as string)).toBe(
        SESSION_ID
      )
      expect(data!.attempt).toBe(0)
      expect(data!.scene).toBe(scene)
      expect(data!.subject).toBe(options.subject)
      expect(data!.amount).toBe(12.34)
      expect(data!.amount_fen).toBe(1234)
      expect(data!.currency_code).toBe("cny")

      const [calledMethod, httpMethod, params] =
        alipayMock.pageExecute.mock.calls[0]
      expect(calledMethod).toBe(method)
      expect(httpMethod).toBe("GET")
      expect(params.bizContent.out_trade_no).toBe(data!.out_trade_no)
      expect(params.bizContent.total_amount).toBe("12.34")
      expect(params.notify_url).toBe(options.notifyUrl)
      expect(params.return_url).toBe(options.returnUrl)
    })

    it("creates a qrcode payment", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        qr_code: "https://qr.alipay.com/xyz",
      })

      const { data } = await service.initiatePayment({
        data: { session_id: SESSION_ID, scene: "qrcode" },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(data!.qr_code).toBe("https://qr.alipay.com/xyz")
      expect(data!.trade_no).toBe("trade_123")
      expect(alipayMock.exec).toHaveBeenCalledWith(
        "alipay.trade.precreate",
        expect.objectContaining({ notify_url: options.notifyUrl })
      )
    })

    it("creates a jsapi payment with the buyer id", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
      })

      const { data } = await service.initiatePayment({
        data: {
          session_id: SESSION_ID,
          scene: "jsapi",
          buyer_id: "buyer_123",
        },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(data!.trade_no).toBe("trade_123")
      const [, params] = alipayMock.exec.mock.calls[0]
      expect(params.bizContent.buyer_id).toBe("buyer_123")
    })

    it("throws for a jsapi payment without a buyer id", async () => {
      await expect(
        service.initiatePayment({
          data: { session_id: SESSION_ID, scene: "jsapi" },
          amount: 12.34,
          currency_code: "cny",
        } as any)
      ).rejects.toThrow(MedusaError)
    })

    it("creates an app payment", async () => {
      alipayMock.sdkExecute.mockReturnValue("app_order_string")

      const { data } = await service.initiatePayment({
        data: { session_id: SESSION_ID, scene: "app" },
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(data!.order_str).toBe("app_order_string")
      expect(alipayMock.sdkExecute).toHaveBeenCalledWith(
        "alipay.trade.app.pay",
        expect.objectContaining({ notify_url: options.notifyUrl })
      )
    })

    it("overrides the storefront-provided provider keys", async () => {
      alipayMock.pageExecute.mockReturnValue("https://m.alipay.example/pay")

      const { data } = await service.initiatePayment({
        data: {
          session_id: SESSION_ID,
          scene: "web",
          out_trade_no: "forged_trade_no",
          amount_fen: 1,
          currency_code: "cny",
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
      const restricted = new AlipayProviderService(container as any, {
        ...options,
        scenes: ["web"],
      })
      ;(restricted as any).alipay_ = alipayMock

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

    it("throws when the gateway rejects the trade", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "40004",
        msg: "Business Failed",
        sub_code: "ACQ.INVALID_PARAMETER",
        sub_msg: "invalid",
      })

      await expect(
        service.initiatePayment({
          data: { session_id: SESSION_ID, scene: "qrcode" },
          amount: 12.34,
          currency_code: "cny",
        } as any)
      ).rejects.toThrow(/ACQ.INVALID_PARAMETER/)
    })
  })

  describe("authorizePayment", () => {
    it.each([
      ["TRADE_SUCCESS", PaymentSessionStatus.CAPTURED],
      ["TRADE_FINISHED", PaymentSessionStatus.CAPTURED],
      ["WAIT_BUYER_PAY", PaymentSessionStatus.PENDING_AUTHORIZATION],
      ["TRADE_CLOSED", PaymentSessionStatus.ERROR],
    ])("maps trade status %s to %s", async (tradeStatus, status) => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        trade_status: tradeStatus,
        total_amount: "12.34",
      })

      const { data, status: returned } = await service.authorizePayment({
        data: buildSessionData(),
      } as any)

      expect(returned).toBe(status)
      expect(data!.trade_no).toBe("trade_123")
      expect(data!.trade_status).toBe(tradeStatus)
    })

    it("treats a trade that does not exist yet as pending", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "40004",
        msg: "Business Failed",
        sub_code: "ACQ.TRADE_NOT_EXIST",
        sub_msg: "Trade does not exist",
      })

      const { status } = await service.authorizePayment({
        data: buildSessionData(),
      } as any)

      expect(status).toBe(PaymentSessionStatus.PENDING_AUTHORIZATION)
    })

    it("throws when the query fails", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "40004",
        msg: "Business Failed",
        sub_code: "ACQ.SYSTEM_ERROR",
        sub_msg: "system error",
      })

      await expect(
        service.authorizePayment({ data: buildSessionData() } as any)
      ).rejects.toThrow(/ACQ.SYSTEM_ERROR/)
    })

    it("throws when the paid amount does not match the session", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        trade_status: "TRADE_SUCCESS",
        total_amount: "99.99",
      })

      await expect(
        service.authorizePayment({ data: buildSessionData() } as any)
      ).rejects.toThrow(/does not match/)
    })
  })

  describe("getPaymentStatus", () => {
    it("returns the mapped trade status", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        trade_status: "TRADE_SUCCESS",
        total_amount: "12.34",
      })

      const { status } = await service.getPaymentStatus({
        data: buildSessionData(),
      } as any)

      expect(status).toBe(PaymentSessionStatus.CAPTURED)
    })
  })

  describe("retrievePayment", () => {
    it("returns the latest trade state", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        trade_status: "WAIT_BUYER_PAY",
        total_amount: "12.34",
      })

      const { data } = await service.retrievePayment({
        data: buildSessionData(),
      } as any)

      expect(data!.trade_no).toBe("trade_123")
      expect(data!.trade_status).toBe("WAIT_BUYER_PAY")
    })
  })

  describe("updatePayment", () => {
    it("only queries the trade when the amount is unchanged", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        trade_status: "WAIT_BUYER_PAY",
        total_amount: "12.34",
      })

      const { status } = await service.updatePayment({
        data: buildSessionData(),
        amount: 12.34,
        currency_code: "cny",
      } as any)

      expect(status).toBe(PaymentSessionStatus.PENDING_AUTHORIZATION)
      expect(alipayMock.exec).toHaveBeenCalledTimes(1)
      expect(alipayMock.exec).toHaveBeenCalledWith(
        "alipay.trade.query",
        expect.anything()
      )
    })

    it("recreates the trade with a new trade number when the amount changes", async () => {
      alipayMock.exec.mockImplementation((method: string) => {
        if (method === "alipay.trade.query") {
          return Promise.resolve({
            code: "10000",
            msg: "Success",
            trade_no: "trade_123",
            trade_status: "WAIT_BUYER_PAY",
            total_amount: "12.34",
          })
        }
        if (method === "alipay.trade.close") {
          return Promise.resolve({ code: "10000", msg: "Success" })
        }
        if (method === "alipay.trade.precreate") {
          return Promise.resolve({
            code: "10000",
            msg: "Success",
            trade_no: "trade_456",
            qr_code: "https://qr.alipay.com/new",
          })
        }
        return Promise.resolve({ code: "40004", msg: "Business Failed" })
      })

      const { data, status } = await service.updatePayment({
        data: buildSessionData({ scene: "qrcode", qr_code: "old" }),
        amount: 99.99,
        currency_code: "cny",
      } as any)

      expect(status).toBe(PaymentSessionStatus.PENDING)
      expect(data!.attempt).toBe(1)
      expect((data!.out_trade_no as string).endsWith("01")).toBe(true)
      expect(data!.amount_fen).toBe(9999)
      expect(data!.qr_code).toBe("https://qr.alipay.com/new")
      expect(alipayMock.exec).toHaveBeenCalledWith(
        "alipay.trade.close",
        expect.anything()
      )
      expect(alipayMock.exec).toHaveBeenCalledWith(
        "alipay.trade.precreate",
        expect.anything()
      )
    })

    it("throws when the trade was already paid", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        trade_status: "TRADE_SUCCESS",
        total_amount: "12.34",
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
      alipayMock.exec.mockImplementation((method: string) =>
        Promise.resolve(
          method === "alipay.trade.query"
            ? {
                code: "10000",
                msg: "Success",
                trade_status: "WAIT_BUYER_PAY",
                total_amount: "12.34",
              }
            : { code: "10000", msg: "Success" }
        )
      )

      const { data } = await service.deletePayment({
        data: buildSessionData(),
      } as any)

      expect(data!.out_trade_no).toBe(`${ULID}00`)
      expect(alipayMock.exec).toHaveBeenCalledWith(
        "alipay.trade.close",
        expect.anything()
      )
    })

    it("returns the data untouched when no trade was created", async () => {
      // The payment module deletes the session with the raw initiation data
      // when persisting it fails, which doesn't hold the trade number yet.
      const data = { session_id: SESSION_ID, scene: "web" }

      const result = await service.deletePayment({ data } as any)

      expect(result).toEqual({ data })
      expect(alipayMock.exec).not.toHaveBeenCalled()
    })

    it("throws with the already-paid code when the trade was paid", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_status: "TRADE_SUCCESS",
        total_amount: "12.34",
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
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_status: "TRADE_SUCCESS",
        total_amount: "12.34",
      })

      await expect(
        service.cancelPayment({ data: buildSessionData() } as any)
      ).rejects.toThrow(/refund/)
    })

    it("closes an unpaid trade and tolerates an already-closed one", async () => {
      alipayMock.exec.mockImplementation((method: string) =>
        Promise.resolve(
          method === "alipay.trade.query"
            ? {
                code: "10000",
                msg: "Success",
                trade_status: "WAIT_BUYER_PAY",
                total_amount: "12.34",
              }
            : {
                code: "40004",
                msg: "Business Failed",
                sub_code: "ACQ.TRADE_HAS_CLOSE",
                sub_msg: "already closed",
              }
        )
      )

      await expect(
        service.cancelPayment({ data: buildSessionData() } as any)
      ).resolves.toBeDefined()
    })
  })

  describe("capturePayment", () => {
    it("throws when the trade has not been paid", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_status: "WAIT_BUYER_PAY",
        total_amount: "12.34",
      })

      await expect(
        service.capturePayment({ data: buildSessionData() } as any)
      ).rejects.toThrow(/has not been paid/)
    })

    it("confirms a paid trade", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        trade_status: "TRADE_SUCCESS",
        total_amount: "12.34",
      })

      const { data } = await service.capturePayment({
        data: buildSessionData(),
      } as any)

      expect(data!.trade_status).toBe("TRADE_SUCCESS")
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

    it("refunds with the idempotency key as the refund request number", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "10000",
        msg: "Success",
        trade_no: "trade_123",
        fund_change: "Y",
        gmt_refund_pay: "2026-01-01 10:00:00",
      })

      const { data } = await service.refundPayment({
        data: buildSessionData(),
        amount: 5,
        context: { idempotency_key: "ref_123" },
      } as any)

      expect(alipayMock.exec).toHaveBeenCalledWith(
        "alipay.trade.refund",
        expect.objectContaining({
          bizContent: expect.objectContaining({
            out_trade_no: `${ULID}00`,
            refund_amount: "5.00",
            out_request_no: "ref_123",
          }),
        })
      )
      expect(data!.last_refund).toMatchObject({
        out_request_no: "ref_123",
        refund_amount: "5.00",
        fund_change: "Y",
      })
    })

    it("throws when the gateway rejects the refund", async () => {
      alipayMock.exec.mockResolvedValue({
        code: "40004",
        msg: "Business Failed",
        sub_code: "ACQ.REFUND_AMT_INCONSISTENT",
        sub_msg: "inconsistent",
      })

      await expect(
        service.refundPayment({
          data: buildSessionData(),
          amount: 5,
          context: { idempotency_key: "ref_123" },
        } as any)
      ).rejects.toThrow(/ACQ.REFUND_AMT_INCONSISTENT/)
    })
  })

  describe("getWebhookActionAndData", () => {
    const successNotifyParams = {
      sign_type: "RSA2",
      sign: "signature",
      out_trade_no: `${ULID}00`,
      trade_status: "TRADE_SUCCESS",
      total_amount: "12.34",
    }

    it("throws for an invalid signature", async () => {
      alipayMock.checkNotifySignV2.mockReturnValue(false)

      await expect(
        service.getWebhookActionAndData({
          data: {},
          rawData: buildNotifyBody(successNotifyParams),
          headers: {},
        })
      ).rejects.toMatchObject({
        type: MedusaError.Types.UNAUTHORIZED,
      })
    })

    it("returns captured for a successful trade", async () => {
      alipayMock.checkNotifySignV2.mockReturnValue(true)

      const { action, data } = await service.getWebhookActionAndData({
        data: {},
        rawData: buildNotifyBody(successNotifyParams),
        headers: {},
      })

      expect(action).toBe(PaymentActions.SUCCESSFUL)
      expect(data).toEqual({ session_id: SESSION_ID, amount: 12.34 })
    })

    it("parses a Buffer body", async () => {
      alipayMock.checkNotifySignV2.mockReturnValue(true)

      const { action } = await service.getWebhookActionAndData({
        data: {},
        rawData: Buffer.from(buildNotifyBody(successNotifyParams)),
        headers: {},
      })

      expect(action).toBe(PaymentActions.SUCCESSFUL)
    })

    it("verifies values holding a percent sign", async () => {
      // The parameters are already decoded, so `checkNotifySign` must not be
      // used: it decodes them again and throws on a stray `%`.
      alipayMock.checkNotifySign.mockImplementation(() => {
        throw new URIError("URI malformed")
      })
      alipayMock.checkNotifySignV2.mockReturnValue(true)

      const { action } = await service.getWebhookActionAndData({
        data: {},
        rawData: buildNotifyBody({
          ...successNotifyParams,
          subject: "50% off",
        }),
        headers: {},
      })

      expect(action).toBe(PaymentActions.SUCCESSFUL)
      expect(alipayMock.checkNotifySign).not.toHaveBeenCalled()
      expect(alipayMock.checkNotifySignV2).toHaveBeenCalledWith(
        expect.objectContaining({ subject: "50% off" })
      )
    })

    it("drops an already-processed payment", async () => {
      alipayMock.checkNotifySignV2.mockReturnValue(true)
      paymentModuleMock.retrievePaymentSession.mockResolvedValue({
        id: SESSION_ID,
        status: PaymentSessionStatus.AUTHORIZED,
        authorized_at: new Date(),
        payment: { id: "pay_123" },
      })

      const { action } = await service.getWebhookActionAndData({
        data: {},
        rawData: buildNotifyBody(successNotifyParams),
        headers: {},
      })

      expect(action).toBe(PaymentActions.NOT_SUPPORTED)
      expect(paymentModuleMock.retrievePaymentSession).toHaveBeenCalledWith(
        SESSION_ID,
        expect.anything()
      )
    })

    it("returns canceled for a closed trade", async () => {
      alipayMock.checkNotifySignV2.mockReturnValue(true)

      const { action, data } = await service.getWebhookActionAndData({
        data: {},
        rawData: buildNotifyBody({
          ...successNotifyParams,
          trade_status: "TRADE_CLOSED",
        }),
        headers: {},
      })

      expect(action).toBe(PaymentActions.CANCELED)
      expect(data!.session_id).toBe(SESSION_ID)
    })

    it("returns not supported for other trade statuses", async () => {
      alipayMock.checkNotifySignV2.mockReturnValue(true)

      const { action } = await service.getWebhookActionAndData({
        data: {},
        rawData: buildNotifyBody({
          ...successNotifyParams,
          trade_status: "WAIT_BUYER_PAY",
        }),
        headers: {},
      })

      expect(action).toBe(PaymentActions.NOT_SUPPORTED)
    })
  })
})
