/**
 * The payment scenes the provider supports. The storefront picks one per
 * payment session through the session's `data.scene`.
 *
 * - `native`: a QR code the customer scans with WeChat (`data.code_url`).
 * - `h5`: WeChat inside the mobile browser, redirect to `data.h5_url`.
 * - `jsapi`: inside WeChat or a mini program, invoke the payment with the
 *   parameters in `data.pay_params` (`wx.requestPayment`).
 * - `app`: a native app, invoke the payment with the parameters in
 *   `data.app_params` (`WXOpenBusinessWebView` / ` WXApi.pay`).
 */
export type WechatPayScene = "native" | "h5" | "jsapi" | "app"

export type WechatPayOptions = {
  /**
   * The app ID of the WeChat application (official account, mini program, or
   * mobile app) the payments are invoked from.
   */
  appId: string
  /**
   * The merchant ID (商户号).
   */
  mchid: string
  /**
   * The serial number of the merchant API certificate whose private key is
   * passed as `privateKey`.
   */
  merchantSerialNo: string
  /**
   * The merchant API certificate's private key, in PEM format. Escaped `\n`
   * sequences and raw base64 without PEM armor are normalized.
   */
  privateKey: string
  /**
   * The 32 character API v3 key, used to decrypt notification resources.
   */
  apiV3Key: string
  /**
   * The WeChat Pay platform public key (or platform certificate's public key),
   * used to verify notification signatures.
   */
  platformPublicKey: string
  /**
   * The serial number of the platform public key, matched against the
   * notification's `Wechatpay-Serial` header.
   */
  platformSerialNo: string
  /**
   * The gateway endpoint. Defaults to `https://api.mch.weixin.qq.com`.
   */
  endpoint?: string
  /**
   * The URL WeChat Pay sends asynchronous payment notifications to. Must point
   * to `{server_url}/hooks/payment/{provider_id}`.
   */
  notifyUrl: string
  /**
   * The scene used when the payment session doesn't pass one. Defaults to
   * `native`.
   */
  defaultScene?: WechatPayScene
  /**
   * The scenes the provider is allowed to create payments for. Defaults to all
   * supported scenes.
   */
  scenes?: WechatPayScene[]
  /**
   * How long, in minutes, an unpaid trade can still be paid. After that the
   * trade is closed by WeChat Pay. Omit to use WeChat Pay's default.
   */
  expireIn?: number
  /**
   * The fallback order description shown to the customer, unless the session
   * passes a `description`.
   */
  description?: string
}

/**
 * The provider-owned data stored on the payment session. Keys are written by
 * the provider and must never be trusted when coming from the storefront.
 */
export type WechatPaySessionData = {
  /**
   * The ID of the Medusa payment session.
   */
  session_id: string
  /**
   * The merchant order number sent to WeChat Pay: the session's ULID plus a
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
  scene: WechatPayScene
  /**
   * The order description shown to the customer.
   */
  description: string
  /**
   * The amount in major units.
   */
  amount: number
  /**
   * The amount in fen, WeChat Pay's smallest CNY unit.
   */
  amount_fen: number
  currency_code: string
  /**
   * The WeChat user's openid, used by the `jsapi` scene.
   */
  openid?: string
  /**
   * The customer's IP address, used by the `h5` scene.
   */
  client_ip?: string
  /**
   * WeChat Pay's transaction id, once the trade exists.
   */
  transaction_id?: string
  /**
   * The trade state as last reported by WeChat Pay.
   */
  trade_state?: string
  /**
   * The QR code URL to render (`native` scene).
   */
  code_url?: string
  /**
   * The URL to redirect to (`h5` scene).
   */
  h5_url?: string
  /**
   * The parameters for `wx.requestPayment` (`jsapi` scene).
   */
  pay_params?: {
    timeStamp: string
    nonceStr: string
    package: string
    signType: "RSA"
    paySign: string
  }
  /**
   * The parameters for the native app SDK (`app` scene).
   */
  app_params?: {
    timeStamp: string
    nonceStr: string
    package: string
    signType: "RSA"
    paySign: string
  }
  last_refund?: {
    out_refund_no: string
    refund_fen: number
    refund_id?: string
    status?: string
  }
}
