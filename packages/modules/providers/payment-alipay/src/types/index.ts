/**
 * The payment scenes the provider supports. The storefront picks one per
 * payment session through the session's `data.scene`.
 *
 * - `web`: Alipay's desktop cashier page (`alipay.trade.page.pay`), redirect
 *   the customer to `data.pay_url`.
 * - `wap`: Alipay's mobile cashier page (`alipay.trade.wap.pay`), redirect the
 *   customer to `data.pay_url`.
 * - `qrcode`: a QR code the customer scans (`alipay.trade.precreate`), render
 *   `data.qr_code`.
 * - `jsapi`: in the Alipay app or mini program (`alipay.trade.create`), call
 *   `my.tradePay({ tradeNO: data.trade_no })`.
 * - `app`: a native app (`alipay.trade.app.pay`), open with the parameters in
 *   `data.order_str`.
 */
export type AlipayScene = "web" | "wap" | "qrcode" | "jsapi" | "app"

export type AlipayOptions = {
  /**
   * The app ID of the Alipay open platform application.
   */
  appId: string
  /**
   * The application's private key, used to sign requests.
   */
  privateKey: string
  /**
   * Alipay's public key, used to verify responses and async notifications.
   */
  alipayPublicKey: string
  /**
   * The URL Alipay sends asynchronous payment notifications to. Must point to
   * `{server_url}/hooks/payment/{provider_id}`.
   */
  notifyUrl: string
  /**
   * Use Alipay's sandbox gateway.
   */
  sandbox?: boolean
  /**
   * Overrides the gateway endpoint. Defaults to the production gateway, or the
   * sandbox gateway when `sandbox` is set.
   */
  gateway?: string
  /**
   * The URL Alipay redirects the customer back to after paying at the
   * `web` and `wap` cashiers, unless overridden per session.
   */
  returnUrl?: string
  /**
   * The URL the customer is sent to when they quit the `wap` cashier without
   * paying.
   */
  quitUrl?: string
  /**
   * The fallback order title shown to the customer, unless the session passes
   * a `subject`.
   */
  subject?: string
  /**
   * The scene used when the payment session doesn't pass one. Defaults to
   * `web`.
   */
  defaultScene?: AlipayScene
  /**
   * The scenes the provider is allowed to create payments for. Defaults to all
   * supported scenes.
   */
  scenes?: AlipayScene[]
  /**
   * How long, in minutes, an unpaid trade can still be paid. After that the
   * trade is closed by Alipay. Omit to use Alipay's default.
   */
  expireIn?: number
}

/**
 * The provider-owned data stored on the payment session. Keys are written by
 * the provider and must never be trusted when coming from the storefront.
 */
export type AlipaySessionData = {
  /**
   * The ID of the Medusa payment session.
   */
  session_id: string
  /**
   * The merchant order number sent to Alipay: the session's ULID plus a
   * two-digit attempt counter.
   */
  out_trade_no: string
  /**
   * How many times a trade was created for the session. Trades are recreated
   * when the session amount changes, as a closed trade number can't be reused.
   */
  attempt: number
  /**
   * The payment scene this trade was created for.
   */
  scene: AlipayScene
  /**
   * The order title shown to the customer.
   */
  subject: string
  /**
   * The amount in major units.
   */
  amount: number
  /**
   * The amount in fen, Alipay's smallest CNY unit.
   */
  amount_fen: number
  currency_code: string
  /**
   * The buyer's Alipay user ID, used by the `jsapi` scene.
   */
  buyer_id?: string
  /**
   * Alipay's trade number, once the trade exists.
   */
  trade_no?: string
  /**
   * The trade status as last reported by Alipay.
   */
  trade_status?: string
  /**
   * The QR code URL to render (`qrcode` scene).
   */
  qr_code?: string
  /**
   * The cashier URL to redirect to (`web` and `wap` scenes).
   */
  pay_url?: string
  /**
   * The signed order string the native client opens (`app` scene).
   */
  order_str?: string
  last_refund?: {
    out_request_no: string
    refund_amount: string
    fund_change?: string
    gmt_refund_pay?: string
  }
}
