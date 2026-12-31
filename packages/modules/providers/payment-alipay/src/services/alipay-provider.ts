import { AlipaySdk } from "alipay-sdk"
import {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  BigNumberInput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  IPaymentModuleService,
  Logger,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import {
  AbstractPaymentProvider,
  MathBN,
  MedusaError,
  Modules,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"

import { AlipayOptions, AlipayScene, AlipaySessionData } from "../types"
import { formatYuan, fromFen, parseYuanToFen, toFen } from "../utils/amounts"
import {
  newTradeNo,
  nextTradeNo,
  sessionIdFromTradeNo,
} from "../utils/trade-no"

type InjectedDependencies = {
  logger?: Logger
} & Record<string, unknown>

/**
 * A minimal shape of the gateway's response. The keys stay snake_case because
 * the SDK client is created with `camelcase: false`.
 */
type AlipayResult = {
  code: string
  msg: string
  sub_code?: string
  sub_msg?: string
  [key: string]: unknown
}

type AlipayCallParams = {
  bizContent: Record<string, unknown>
  notify_url?: string
  return_url?: string
}

const SUPPORTED_SCENES: AlipayScene[] = ["web", "wap", "qrcode", "jsapi", "app"]

const SANDBOX_GATEWAY = "https://openapi.alipaydev.com/gateway.do"
const PRODUCTION_GATEWAY = "https://openapi.alipay.com/gateway.do"
const SUCCESS_RESPONSE_CODE = "10000"
const SUB_CODE_TRADE_NOT_EXIST = "ACQ.TRADE_NOT_EXIST"
const SUB_CODE_TRADE_ALREADY_CLOSED = "ACQ.TRADE_HAS_CLOSE"
const TRADE_STATUSES_PAID = ["TRADE_SUCCESS", "TRADE_FINISHED"]

export class AlipayProviderService extends AbstractPaymentProvider<AlipayOptions> {
  static identifier = "alipay"

  protected logger_: Logger
  protected options_: AlipayOptions
  protected alipay_: AlipaySdk

  constructor(container: InjectedDependencies, options: AlipayOptions) {
    super(container, options)

    this.logger_ = (container.logger ?? console) as Logger
    this.options_ = options
    this.alipay_ = this.createClient_()
  }

  static validateOptions(options: Record<any, any>): void | never {
    if (!options.appId) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "appId is required in the provider's options."
      )
    }
    if (!options.privateKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "privateKey is required in the provider's options."
      )
    }
    if (!options.alipayPublicKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "alipayPublicKey is required in the provider's options."
      )
    }
    if (!options.notifyUrl) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "notifyUrl is required in the provider's options, so Alipay can send payment notifications."
      )
    }
    if (
      options.defaultScene &&
      !SUPPORTED_SCENES.includes(options.defaultScene)
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Scene ${options.defaultScene} is not supported. Supported scenes: ${SUPPORTED_SCENES.join(", ")}.`
      )
    }
    if (options.scenes) {
      for (const scene of options.scenes) {
        if (!SUPPORTED_SCENES.includes(scene)) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Scene ${scene} is not supported. Supported scenes: ${SUPPORTED_SCENES.join(", ")}.`
          )
        }
      }
    }
    if (
      options.expireIn != null &&
      (!Number.isInteger(options.expireIn) || options.expireIn <= 0)
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "expireIn must be a positive integer, in minutes."
      )
    }
  }

  /**
   * Alipay pays out as soon as the customer confirms, so a paid trade is
   * mapped to `captured` and an unpaid one to `pending_authorization`. That
   * lets the order be placed before the customer pays: the async notification
   * (or a later authorization call) then completes the payment.
   */
  async initiatePayment({
    data,
    amount,
    currency_code,
  }: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    this.validateCurrency_(currency_code)

    const sessionData = this.buildSessionData_(data, amount)
    const outputData = await this.initiateTrade_(sessionData)

    return {
      id: sessionData.session_id,
      data: outputData,
      status: PaymentSessionStatus.PENDING,
    }
  }

  async authorizePayment({
    data,
  }: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const sessionData = this.asSessionData_(data)
    const { status, tradeNo, tradeStatus } = await this.queryTrade_(sessionData)

    return {
      data: this.withTradeState_(sessionData, tradeNo, tradeStatus),
      status,
    }
  }

  async getPaymentStatus({
    data,
  }: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const sessionData = this.asSessionData_(data)
    const { status } = await this.queryTrade_(sessionData)

    return { status }
  }

  async retrievePayment({
    data,
  }: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const sessionData = this.asSessionData_(data)
    const { tradeNo, tradeStatus } = await this.queryTrade_(sessionData)

    return {
      data: this.withTradeState_(sessionData, tradeNo, tradeStatus),
    }
  }

  async updatePayment({
    data,
    amount,
    currency_code,
  }: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    this.validateCurrency_(currency_code)

    const sessionData = this.asSessionData_(data)
    const fen = toFen(amount)

    if (fen === sessionData.amount_fen) {
      const { status, tradeNo, tradeStatus } =
        await this.queryTrade_(sessionData)
      return {
        data: this.withTradeState_(sessionData, tradeNo, tradeStatus),
        status,
      }
    }

    const { status } = await this.queryTrade_(sessionData)
    if (status === PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Cannot update the amount of the payment session: the Alipay trade ${sessionData.out_trade_no} was already paid`
      )
    }

    // A closed trade number can't be reused with a new amount, so the trade is
    // recreated under a new number with an incremented attempt counter.
    await this.closeTrade_(sessionData)

    const updatedData = await this.initiateTrade_({
      ...sessionData,
      out_trade_no: nextTradeNo(sessionData.out_trade_no),
      attempt: sessionData.attempt + 1,
      amount: MathBN.convert(amount).toNumber(),
      amount_fen: fen,
    })

    return { data: updatedData, status: PaymentSessionStatus.PENDING }
  }

  async deletePayment({
    data,
  }: DeletePaymentInput): Promise<DeletePaymentOutput> {
    // The payment module deletes the session with the raw initiation data when
    // persisting it fails, which doesn't hold the trade number yet.
    if (!data?.out_trade_no) {
      return { data }
    }

    const sessionData = this.asSessionData_(data)
    const { status } = await this.queryTrade_(sessionData)

    if (status === PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Cannot delete the payment session: the Alipay trade ${sessionData.out_trade_no} was already paid`,
        MedusaError.Codes.PAYMENT_SESSION_ALREADY_PAID
      )
    }

    await this.closeTrade_(sessionData)
    return { data: sessionData }
  }

  async cancelPayment({
    data,
  }: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const sessionData = this.asSessionData_(data)
    const { status } = await this.queryTrade_(sessionData)

    if (status === PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "The payment was already captured. Use the refund flow instead of cancelling it."
      )
    }

    await this.closeTrade_(sessionData)
    return { data: sessionData }
  }

  /**
   * Alipay has no separate capture step: the trade is settled when the
   * customer pays. This only confirms the trade was paid.
   */
  async capturePayment({
    data,
  }: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const sessionData = this.asSessionData_(data)
    const { status, tradeNo, tradeStatus } = await this.queryTrade_(sessionData)

    if (status !== PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Cannot capture the payment: the Alipay trade ${sessionData.out_trade_no} has not been paid yet`
      )
    }

    return {
      data: this.withTradeState_(sessionData, tradeNo, tradeStatus),
    }
  }

  async refundPayment({
    data,
    amount,
    context,
  }: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const sessionData = this.asSessionData_(data)
    const idempotencyKey = context?.idempotency_key as string | undefined

    if (!idempotencyKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "An idempotency key is required to refund an Alipay payment"
      )
    }

    const result = await this.exec_("alipay.trade.refund", {
      bizContent: {
        out_trade_no: sessionData.out_trade_no,
        refund_amount: formatYuan(amount),
        // The refund request number makes retries and partial refunds
        // idempotent: replaying the same request returns the same result.
        out_request_no: idempotencyKey,
      },
    })
    this.assertSuccess_(
      result,
      `Alipay refund failed for trade ${sessionData.out_trade_no}`
    )

    return {
      data: {
        ...sessionData,
        trade_no: (result.trade_no as string) ?? sessionData.trade_no,
        last_refund: {
          out_request_no: idempotencyKey,
          refund_amount: formatYuan(amount),
          fund_change: result.fund_change as string | undefined,
          gmt_refund_pay: result.gmt_refund_pay as string | undefined,
        },
      },
    }
  }

  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    const params = this.parseNotifyBody_(payload.rawData)

    if (!this.verifyNotify_(params)) {
      throw new MedusaError(
        MedusaError.Types.UNAUTHORIZED,
        "Invalid Alipay notify signature"
      )
    }

    const outTradeNo = params.out_trade_no
    if (!outTradeNo || !params.trade_status) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    const sessionId = sessionIdFromTradeNo(outTradeNo)

    switch (params.trade_status) {
      case "TRADE_SUCCESS":
      case "TRADE_FINISHED": {
        // The gateway keeps retrying until it receives `success`, so a
        // payment that was already recorded from a previous notification is
        // dropped here.
        if (await this.isSessionProcessed_(sessionId)) {
          return { action: PaymentActions.NOT_SUPPORTED }
        }

        return {
          action: PaymentActions.SUCCESSFUL,
          data: {
            session_id: sessionId,
            amount: fromFen(parseYuanToFen(params.total_amount)),
          },
        }
      }
      case "TRADE_CLOSED":
        return {
          action: PaymentActions.CANCELED,
          data: {
            session_id: sessionId,
            amount: fromFen(parseYuanToFen(params.total_amount)),
          },
        }
      default:
        return { action: PaymentActions.NOT_SUPPORTED }
    }
  }

  /**
   * Creates the SDK client. Protected so tests can replace the client.
   */
  protected createClient_(): AlipaySdk {
    return new AlipaySdk({
      appId: this.options_.appId,
      privateKey: this.options_.privateKey,
      alipayPublicKey: this.options_.alipayPublicKey,
      signType: "RSA2",
      // Keep the gateway's snake_case keys, matching Alipay's API reference.
      camelcase: false,
      gateway: this.getGateway_(),
    })
  }

  protected getGateway_(): string {
    if (this.options_.gateway) {
      return this.options_.gateway
    }
    return this.options_.sandbox ? SANDBOX_GATEWAY : PRODUCTION_GATEWAY
  }

  /**
   * Builds the session's provider-owned data. Storefront input is only read
   * for the keys copied explicitly below, so a crafted session payload can't
   * forge the trade number, amount, or currency.
   */
  protected buildSessionData_(
    data: Record<string, unknown> | undefined,
    amount: BigNumberInput
  ): AlipaySessionData {
    const sessionId = data?.session_id as string | undefined
    if (!sessionId) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The payment session id is missing from the payment session data"
      )
    }

    return {
      session_id: sessionId,
      out_trade_no: newTradeNo(sessionId),
      attempt: 0,
      scene: this.resolveScene_(data?.scene),
      subject: (data?.subject as string) ?? this.options_.subject ?? "Order",
      amount: MathBN.convert(amount).toNumber(),
      amount_fen: toFen(amount),
      currency_code: "cny",
      buyer_id: data?.buyer_id as string | undefined,
    }
  }

  /**
   * Creates the trade with Alipay and returns the session data enriched with
   * the scene's payment details.
   */
  protected async initiateTrade_(
    data: AlipaySessionData
  ): Promise<AlipaySessionData> {
    const bizContent: Record<string, unknown> = {
      out_trade_no: data.out_trade_no,
      total_amount: formatYuan(data.amount),
      subject: data.subject,
    }

    if (this.options_.expireIn) {
      bizContent.timeout_express = String(this.options_.expireIn)
    }

    switch (data.scene) {
      case "web":
      case "wap": {
        if (data.scene === "wap" && this.options_.quitUrl) {
          bizContent.quit_url = this.options_.quitUrl
        }

        const payUrl = this.alipay_.pageExecute(
          data.scene === "web"
            ? "alipay.trade.page.pay"
            : "alipay.trade.wap.pay",
          "GET",
          this.withNotifyParams_({ bizContent }, true)
        )

        return { ...data, pay_url: payUrl }
      }
      case "qrcode": {
        const result = await this.exec_(
          "alipay.trade.precreate",
          this.withNotifyParams_({ bizContent })
        )
        this.assertSuccess_(
          result,
          `Alipay precreation failed for trade ${data.out_trade_no}`
        )

        return {
          ...data,
          trade_no: result.trade_no as string,
          qr_code: result.qr_code as string,
        }
      }
      case "jsapi": {
        if (!data.buyer_id) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            "The jsapi scene requires the buyer_id of the Alipay user in the payment session data"
          )
        }

        const result = await this.exec_(
          "alipay.trade.create",
          this.withNotifyParams_({
            bizContent: { ...bizContent, buyer_id: data.buyer_id },
          })
        )
        this.assertSuccess_(
          result,
          `Alipay trade creation failed for trade ${data.out_trade_no}`
        )

        return { ...data, trade_no: result.trade_no as string }
      }
      case "app": {
        const orderStr = this.alipay_.sdkExecute(
          "alipay.trade.app.pay",
          this.withNotifyParams_({ bizContent }, true)
        )

        return { ...data, order_str: orderStr }
      }
    }
  }

  /**
   * Queries the trade's state from Alipay and maps it to a payment session
   * status. A trade that doesn't exist yet means the customer hasn't opened
   * the cashier, which is still a pending payment.
   */
  protected async queryTrade_(data: AlipaySessionData): Promise<{
    status: PaymentSessionStatus
    tradeNo?: string
    tradeStatus?: string
  }> {
    const result = await this.exec_("alipay.trade.query", {
      bizContent: {
        out_trade_no: data.out_trade_no,
        ...(data.trade_no ? { trade_no: data.trade_no } : {}),
      },
    })

    if (result.code !== SUCCESS_RESPONSE_CODE) {
      if (result.sub_code === SUB_CODE_TRADE_NOT_EXIST) {
        return { status: PaymentSessionStatus.PENDING_AUTHORIZATION }
      }

      throw this.buildError_(
        `Alipay trade query failed for ${data.out_trade_no}`,
        new Error(this.describeResult_(result))
      )
    }

    // The amount is checked against the provider-owned session data, not the
    // storefront's input, so a tampered session can't pass a different amount.
    const amountFen = parseYuanToFen(result.total_amount as string)
    if (amountFen !== data.amount_fen) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `The Alipay trade ${data.out_trade_no} amount ${result.total_amount} does not match the payment session amount`
      )
    }

    return {
      status: this.mapTradeStatus_(result.trade_status as string),
      tradeNo: result.trade_no as string | undefined,
      tradeStatus: result.trade_status as string | undefined,
    }
  }

  protected mapTradeStatus_(tradeStatus: string): PaymentSessionStatus {
    if (TRADE_STATUSES_PAID.includes(tradeStatus)) {
      return PaymentSessionStatus.CAPTURED
    }
    if (tradeStatus === "TRADE_CLOSED") {
      return PaymentSessionStatus.ERROR
    }
    return PaymentSessionStatus.PENDING_AUTHORIZATION
  }

  /**
   * Closes an unpaid trade. Closing an already-closed trade is tolerated, as
   * the callers race with notifications that close the trade themselves.
   */
  protected async closeTrade_(data: AlipaySessionData): Promise<void> {
    const result = await this.exec_("alipay.trade.close", {
      bizContent: {
        out_trade_no: data.out_trade_no,
        ...(data.trade_no ? { trade_no: data.trade_no } : {}),
      },
    })

    if (
      result.code === SUCCESS_RESPONSE_CODE ||
      result.sub_code === SUB_CODE_TRADE_NOT_EXIST ||
      result.sub_code === SUB_CODE_TRADE_ALREADY_CLOSED
    ) {
      return
    }

    throw this.buildError_(
      `Alipay trade close failed for ${data.out_trade_no}`,
      new Error(this.describeResult_(result))
    )
  }

  protected withNotifyParams_(
    params: AlipayCallParams,
    withReturnUrl = false
  ): AlipayCallParams {
    const result = {
      ...params,
      notify_url: this.options_.notifyUrl,
    }

    if (withReturnUrl && this.options_.returnUrl) {
      result.return_url = this.options_.returnUrl
    }

    return result
  }

  protected async exec_(
    method: string,
    params: AlipayCallParams
  ): Promise<AlipayResult> {
    try {
      return (await this.alipay_.exec(method, params)) as AlipayResult
    } catch (error) {
      throw this.buildError_(`Alipay request to ${method} failed`, error)
    }
  }

  protected assertSuccess_(result: AlipayResult, message: string): void {
    if (result.code !== SUCCESS_RESPONSE_CODE) {
      throw this.buildError_(message, new Error(this.describeResult_(result)))
    }
  }

  protected describeResult_(result: AlipayResult): string {
    const sub = result.sub_code
      ? ` (${result.sub_code}: ${result.sub_msg})`
      : ""
    return `${result.code} ${result.msg}${sub}`
  }

  protected asSessionData_(
    data: Record<string, unknown> | undefined
  ): AlipaySessionData {
    if (!data?.out_trade_no) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The payment session data does not contain the Alipay trade number"
      )
    }

    return data as AlipaySessionData
  }

  protected withTradeState_(
    data: AlipaySessionData,
    tradeNo: string | undefined,
    tradeStatus: string | undefined
  ): AlipaySessionData {
    return {
      ...data,
      trade_no: tradeNo ?? data.trade_no,
      trade_status: tradeStatus,
    }
  }

  protected resolveScene_(scene: unknown): AlipayScene {
    const resolved = (scene ??
      this.options_.defaultScene ??
      "web") as AlipayScene
    const allowed = this.options_.scenes ?? SUPPORTED_SCENES

    if (!SUPPORTED_SCENES.includes(resolved)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Scene ${resolved} is not supported. Supported scenes: ${SUPPORTED_SCENES.join(", ")}.`
      )
    }
    if (!allowed.includes(resolved)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Scene ${resolved} is not enabled. Enabled scenes: ${allowed.join(", ")}.`
      )
    }

    return resolved
  }

  protected validateCurrency_(currencyCode: string): void {
    if (currencyCode?.toLowerCase() !== "cny") {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Alipay only supports CNY payments, received: ${currencyCode}`
      )
    }
  }

  /**
   * Parses an async notification's urlencoded body into its parameters.
   */
  protected parseNotifyBody_(rawData: string | Buffer): Record<string, string> {
    const raw = Buffer.isBuffer(rawData) ? rawData.toString("utf8") : rawData
    return Object.fromEntries(new URLSearchParams(raw))
  }

  /**
   * Verifies the notification's signature with Alipay's public key. The
   * parameters are already decoded by `parseNotifyBody_`, so they must be
   * verified as-is: `checkNotifySign` decodes them again and throws a
   * `URIError` on a value holding a `%`, e.g. a subject like `50% off`.
   */
  protected verifyNotify_(params: Record<string, string>): boolean {
    if (!params.sign || !params.sign_type) {
      return false
    }

    return this.alipay_.checkNotifySignV2(params)
  }

  /**
   * Whether the payment session was already authorized or captured. Used to
   * drop notifications the gateway repeats until it receives `success`.
   */
  protected async isSessionProcessed_(sessionId: string): Promise<boolean> {
    try {
      const container = this.container as {
        resolve<T>(key: string): T
      }
      const paymentModule = container.resolve<IPaymentModuleService>(
        Modules.PAYMENT
      )
      const session = await paymentModule.retrievePaymentSession(sessionId, {
        relations: ["payment"],
      })

      return (
        !!session.payment ||
        !!session.authorized_at ||
        session.status === PaymentSessionStatus.AUTHORIZED ||
        session.status === PaymentSessionStatus.CAPTURED
      )
    } catch {
      // The session can't be read (e.g. it was deleted); let the action
      // through and let the workflow decide what to do with it.
      return false
    }
  }

  protected buildError_(message: string, error: unknown): Error {
    const fullMessage = `${message}: ${(error as Error)?.message ?? String(error)}`

    if (MedusaError.isMedusaError(error)) {
      const medusaError = error as MedusaError
      return new MedusaError(medusaError.type, fullMessage, medusaError.code)
    }

    return new Error(fullMessage)
  }
}

export default AlipayProviderService
