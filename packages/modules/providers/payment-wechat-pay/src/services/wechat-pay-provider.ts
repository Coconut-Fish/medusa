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

import {
  WechatPayOptions,
  WechatPayScene,
  WechatPaySessionData,
} from "../types"
import { WechatPayClient } from "../utils/client"
import { fromFen, toFen } from "../utils/amounts"
import {
  buildPayParams,
  decryptResource,
  isTimestampValid,
  normalizePem,
  verifyNotifySignature,
} from "../utils/signature"
import {
  newTradeNo,
  nextTradeNo,
  sessionIdFromTradeNo,
} from "../utils/trade-no"
import { formatWechatTime } from "../utils/time"

type InjectedDependencies = {
  logger?: Logger
} & Record<string, unknown>

const SUPPORTED_SCENES: WechatPayScene[] = ["native", "h5", "jsapi", "app"]
const DEFAULT_ENDPOINT = "https://api.mch.weixin.qq.com"

// Trade states that map to an error, i.e. the trade can't be paid anymore.
const TRADE_STATES_ERROR = ["CLOSED", "REVOKED", "PAYERROR"]
// Trade states that mean the customer paid.
const TRADE_STATES_PAID = ["SUCCESS", "REFUND"]
// Close-order error codes that are fine to swallow: the trade either doesn't
// exist (nothing to close), or was already closed or revoked.
const TOLERATED_CLOSE_ERROR_CODES = [
  "ORDER_NOT_EXIST",
  "ORDER_CLOSED",
  "ORDERREVOKED",
]

export class WechatPayProviderService extends AbstractPaymentProvider<WechatPayOptions> {
  static identifier = "wechat-pay"

  protected logger_: Logger
  protected options_: WechatPayOptions
  protected privateKey_: string
  protected client_: WechatPayClient

  constructor(container: InjectedDependencies, options: WechatPayOptions) {
    super(container, options)

    this.logger_ = (container.logger ?? console) as Logger
    this.options_ = options
    this.privateKey_ = normalizePem(options.privateKey)
    this.client_ = this.createClient_()
  }

  static validateOptions(options: Record<any, any>): void | never {
    if (!options.appId) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "appId is required in the provider's options."
      )
    }
    if (!options.mchid) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "mchid is required in the provider's options."
      )
    }
    if (!options.merchantSerialNo) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "merchantSerialNo is required in the provider's options."
      )
    }
    if (!options.privateKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "privateKey is required in the provider's options."
      )
    }
    if (!options.apiV3Key || options.apiV3Key.length !== 32) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "apiV3Key must be the 32 character API v3 key."
      )
    }
    if (!options.platformPublicKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "platformPublicKey is required in the provider's options."
      )
    }
    if (!options.platformSerialNo) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "platformSerialNo is required in the provider's options."
      )
    }
    if (!options.notifyUrl) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "notifyUrl is required in the provider's options, so WeChat Pay can send payment notifications."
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
   * WeChat Pay settles as soon as the customer pays, so a paid trade is mapped
   * to `captured` and an unpaid one to `pending_authorization`. That lets the
   * order be placed before the customer pays: the async notification (or a
   * later authorization call) then completes the payment.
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
    const { status, transactionId, tradeState } =
      await this.queryTrade_(sessionData)

    return {
      data: this.withTradeState_(sessionData, transactionId, tradeState),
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
    const { transactionId, tradeState } = await this.queryTrade_(sessionData)

    return {
      data: this.withTradeState_(sessionData, transactionId, tradeState),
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
      const { status, transactionId, tradeState } =
        await this.queryTrade_(sessionData)
      return {
        data: this.withTradeState_(sessionData, transactionId, tradeState),
        status,
      }
    }

    const { status, tradeState } = await this.queryTrade_(sessionData)
    if (status === PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Cannot update the amount of the payment session: the WeChat Pay trade ${sessionData.out_trade_no} was already paid`
      )
    }

    // A closed trade number can't be reused with a new amount, so the trade is
    // recreated under a new number with an incremented attempt counter.
    await this.closeTrade_(sessionData, tradeState)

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
    const { status, tradeState } = await this.queryTrade_(sessionData)

    if (status === PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Cannot delete the payment session: the WeChat Pay trade ${sessionData.out_trade_no} was already paid`,
        MedusaError.Codes.PAYMENT_SESSION_ALREADY_PAID
      )
    }

    await this.closeTrade_(sessionData, tradeState)
    return { data: sessionData }
  }

  async cancelPayment({
    data,
  }: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const sessionData = this.asSessionData_(data)
    const { status, tradeState } = await this.queryTrade_(sessionData)

    if (status === PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "The payment was already captured. Use the refund flow instead of cancelling it."
      )
    }

    await this.closeTrade_(sessionData, tradeState)
    return { data: sessionData }
  }

  /**
   * WeChat Pay has no separate capture step: the trade is settled when the
   * customer pays. This only confirms the trade was paid.
   */
  async capturePayment({
    data,
  }: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const sessionData = this.asSessionData_(data)
    const { status, transactionId, tradeState } =
      await this.queryTrade_(sessionData)

    if (status !== PaymentSessionStatus.CAPTURED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Cannot capture the payment: the WeChat Pay trade ${sessionData.out_trade_no} has not been paid yet`
      )
    }

    return {
      data: this.withTradeState_(sessionData, transactionId, tradeState),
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
        "An idempotency key is required to refund a WeChat Pay payment"
      )
    }

    const result = await this.client_.request<{
      refund_id?: string
      status?: string
    }>("POST", "/v3/refund/domestic/refunds", {
      out_trade_no: sessionData.out_trade_no,
      // The refund number makes retries and partial refunds idempotent:
      // replaying the same request returns the same refund.
      out_refund_no: idempotencyKey,
      amount: {
        refund: toFen(amount),
        total: sessionData.amount_fen,
        currency: "CNY",
      },
    })

    return {
      data: {
        ...sessionData,
        last_refund: {
          out_refund_no: idempotencyKey,
          refund_fen: toFen(amount),
          refund_id: result.refund_id,
          status: result.status,
        },
      },
    }
  }

  async getWebhookActionAndData(
    payload: ProviderWebhookPayload["payload"]
  ): Promise<WebhookActionResult> {
    this.verifyNotify_(payload)

    const raw = Buffer.isBuffer(payload.rawData)
      ? payload.rawData.toString("utf8")
      : payload.rawData

    const notification = JSON.parse(raw) as {
      event_type?: string
      resource?: { ciphertext: string; nonce: string; associated_data?: string }
    }

    if (
      notification.event_type !== "TRANSACTION.SUCCESS" ||
      !notification.resource
    ) {
      // Refund notifications and other events aren't handled: refunds made
      // through Medusa are recorded when they're requested.
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    const transaction = JSON.parse(
      decryptResource({
        ciphertext: notification.resource.ciphertext,
        nonce: notification.resource.nonce,
        associatedData: notification.resource.associated_data,
        apiV3Key: this.options_.apiV3Key,
      })
    ) as {
      out_trade_no?: string
      amount?: { payer_total?: number; total?: number }
    }

    const outTradeNo = transaction.out_trade_no
    if (!outTradeNo) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    const sessionId = sessionIdFromTradeNo(outTradeNo)

    // The gateway keeps retrying until it receives a success response, so a
    // payment that was already recorded from a previous notification is
    // dropped here.
    if (await this.isSessionProcessed_(sessionId)) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    return {
      action: PaymentActions.SUCCESSFUL,
      data: {
        session_id: sessionId,
        amount: fromFen(
          transaction.amount?.payer_total ?? transaction.amount?.total ?? 0
        ),
      },
    }
  }

  /**
   * Creates the HTTP client. Protected so tests can replace the client.
   */
  protected createClient_(): WechatPayClient {
    return new WechatPayClient({
      endpoint: this.options_.endpoint ?? DEFAULT_ENDPOINT,
      mchid: this.options_.mchid,
      merchantSerialNo: this.options_.merchantSerialNo,
      privateKey: this.privateKey_,
    })
  }

  /**
   * Builds the session's provider-owned data. Storefront input is only read
   * for the keys copied explicitly below, so a crafted session payload can't
   * forge the trade number, amount, or currency.
   */
  protected buildSessionData_(
    data: Record<string, unknown> | undefined,
    amount: BigNumberInput
  ): WechatPaySessionData {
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
      description:
        (data?.description as string) ?? this.options_.description ?? "Order",
      amount: MathBN.convert(amount).toNumber(),
      amount_fen: toFen(amount),
      currency_code: "cny",
      openid: data?.openid as string | undefined,
      client_ip: data?.client_ip as string | undefined,
    }
  }

  /**
   * Creates the trade with WeChat Pay and returns the session data enriched
   * with the scene's payment details.
   */
  protected async initiateTrade_(
    data: WechatPaySessionData
  ): Promise<WechatPaySessionData> {
    const body: Record<string, unknown> = {
      appid: this.options_.appId,
      mchid: this.options_.mchid,
      description: data.description,
      out_trade_no: data.out_trade_no,
      notify_url: this.options_.notifyUrl,
      amount: { total: data.amount_fen, currency: "CNY" },
    }

    if (this.options_.expireIn) {
      body.time_expire = formatWechatTime(
        new Date(Date.now() + this.options_.expireIn * 60_000)
      )
    }

    switch (data.scene) {
      case "native": {
        const result = await this.client_.request<{ code_url: string }>(
          "POST",
          "/v3/pay/transactions/native",
          body
        )
        return { ...data, code_url: result.code_url }
      }
      case "h5": {
        if (!data.client_ip) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            "The h5 scene requires the client_ip of the customer in the payment session data"
          )
        }

        const result = await this.client_.request<{ h5_url: string }>(
          "POST",
          "/v3/pay/transactions/h5",
          {
            ...body,
            scene_info: {
              payer_client_ip: data.client_ip,
              h5_info: { type: "Wap" },
            },
          }
        )
        return { ...data, h5_url: result.h5_url }
      }
      case "jsapi": {
        if (!data.openid) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            "The jsapi scene requires the openid of the WeChat user in the payment session data"
          )
        }

        const result = await this.client_.request<{ prepay_id: string }>(
          "POST",
          "/v3/pay/transactions/jsapi",
          { ...body, payer: { openid: data.openid } }
        )
        return {
          ...data,
          pay_params: buildPayParams({
            appId: this.options_.appId,
            prepayId: result.prepay_id,
            privateKey: this.privateKey_,
          }),
        }
      }
      case "app": {
        const result = await this.client_.request<{ prepay_id: string }>(
          "POST",
          "/v3/pay/transactions/app",
          body
        )
        return {
          ...data,
          app_params: buildPayParams({
            appId: this.options_.appId,
            prepayId: result.prepay_id,
            privateKey: this.privateKey_,
          }),
        }
      }
    }
  }

  /**
   * Queries the trade's state from WeChat Pay and maps it to a payment session
   * status.
   */
  protected async queryTrade_(data: WechatPaySessionData): Promise<{
    status: PaymentSessionStatus
    transactionId?: string
    tradeState?: string
  }> {
    const result = await this.client_.request<{
      trade_state: string
      transaction_id?: string
      amount?: { total?: number }
    }>(
      "GET",
      `/v3/pay/transactions/out-trade-no/${data.out_trade_no}?mchid=${this.options_.mchid}`
    )

    // The amount is checked against the provider-owned session data, not the
    // storefront's input, so a tampered session can't pass a different amount.
    const amountFen = result.amount?.total
    if (amountFen != null && amountFen !== data.amount_fen) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `The WeChat Pay trade ${data.out_trade_no} amount does not match the payment session amount`
      )
    }

    return {
      status: this.mapTradeState_(result.trade_state),
      transactionId: result.transaction_id,
      tradeState: result.trade_state,
    }
  }

  protected mapTradeState_(tradeState: string): PaymentSessionStatus {
    if (TRADE_STATES_PAID.includes(tradeState)) {
      return PaymentSessionStatus.CAPTURED
    }
    if (TRADE_STATES_ERROR.includes(tradeState)) {
      return PaymentSessionStatus.ERROR
    }
    return PaymentSessionStatus.PENDING_AUTHORIZATION
  }

  /**
   * Closes an unpaid trade. A trade that was never created doesn't need
   * closing, and an already-closed trade is tolerated, as the callers race
   * with notifications that close the trade themselves.
   */
  protected async closeTrade_(
    data: WechatPaySessionData,
    tradeState?: string
  ): Promise<void> {
    if (tradeState === "NOTEXIST") {
      return
    }

    try {
      // Close requests respond with 204 and no body on success.
      await this.client_.request(
        "POST",
        `/v3/pay/transactions/out-trade-no/${data.out_trade_no}/close`,
        { mchid: this.options_.mchid }
      )
    } catch (error) {
      const code = (error as MedusaError)?.code
      if (!code || !TOLERATED_CLOSE_ERROR_CODES.includes(code)) {
        throw error
      }
    }
  }

  protected withTradeState_(
    data: WechatPaySessionData,
    transactionId: string | undefined,
    tradeState: string | undefined
  ): WechatPaySessionData {
    return {
      ...data,
      transaction_id: transactionId ?? data.transaction_id,
      trade_state: tradeState,
    }
  }

  protected resolveScene_(scene: unknown): WechatPayScene {
    const resolved = (scene ??
      this.options_.defaultScene ??
      "native") as WechatPayScene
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
        `WeChat Pay only supports CNY payments, received: ${currencyCode}`
      )
    }
  }

  protected asSessionData_(
    data: Record<string, unknown> | undefined
  ): WechatPaySessionData {
    if (!data?.out_trade_no) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The payment session data does not contain the WeChat Pay trade number"
      )
    }

    return data as WechatPaySessionData
  }

  /**
   * Verifies the notification's signature with the platform public key,
   * including the serial number and a replay-protection window on the
   * timestamp.
   */
  protected verifyNotify_(payload: ProviderWebhookPayload["payload"]): void {
    const headers = payload.headers
    const signature = headers["wechatpay-signature"] as string | undefined
    const timestamp = headers["wechatpay-timestamp"] as string | undefined
    const nonce = headers["wechatpay-nonce"] as string | undefined
    const serial = headers["wechatpay-serial"] as string | undefined

    if (!signature || !timestamp || !nonce) {
      throw new MedusaError(
        MedusaError.Types.UNAUTHORIZED,
        "Missing WeChat Pay notification signature headers"
      )
    }

    if (serial !== this.options_.platformSerialNo) {
      throw new MedusaError(
        MedusaError.Types.UNAUTHORIZED,
        `The notification was signed with the serial ${serial}, but ${this.options_.platformSerialNo} is configured`
      )
    }

    if (!isTimestampValid(timestamp)) {
      throw new MedusaError(
        MedusaError.Types.UNAUTHORIZED,
        "The notification timestamp is outside the acceptable window"
      )
    }

    const raw = Buffer.isBuffer(payload.rawData)
      ? payload.rawData.toString("utf8")
      : payload.rawData

    if (
      !verifyNotifySignature({
        timestamp,
        nonce,
        body: raw,
        signature,
        platformPublicKey: this.options_.platformPublicKey,
      })
    ) {
      throw new MedusaError(
        MedusaError.Types.UNAUTHORIZED,
        "Invalid WeChat Pay notification signature"
      )
    }
  }

  /**
   * Whether the payment session was already authorized or captured. Used to
   * drop notifications the gateway repeats until it receives a success
   * response.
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
}

export default WechatPayProviderService
