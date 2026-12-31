import { MedusaError } from "@medusajs/framework/utils"

import { buildAuthorizationHeader, newNonce } from "./signature"

type WechatPayClientOptions = {
  endpoint: string
  mchid: string
  merchantSerialNo: string
  privateKey: string
}

/**
 * A minimal HTTP client for WeChat Pay's API v3. It signs every request with
 * the merchant's private key and maps gateway errors to `MedusaError`s.
 */
export class WechatPayClient {
  protected options_: WechatPayClientOptions

  constructor(options: WechatPayClientOptions) {
    this.options_ = options
  }

  async request<T = Record<string, unknown>>(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>
  ): Promise<T> {
    const bodyString = body ? JSON.stringify(body) : ""
    const timestamp = String(Math.floor(Date.now() / 1000))
    const nonce = newNonce()

    const authorization = buildAuthorizationHeader({
      method,
      // The signed message uses the path with the query string, exactly as
      // sent to the gateway.
      path,
      timestamp,
      nonce,
      body: bodyString,
      privateKey: this.options_.privateKey,
      mchid: this.options_.mchid,
      serialNo: this.options_.merchantSerialNo,
    })

    let response: Response
    try {
      response = await fetch(`${this.options_.endpoint}${path}`, {
        method,
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "medusa-payment-wechat-pay",
        },
        body: method === "GET" ? undefined : bodyString,
      })
    } catch (error) {
      throw new Error(
        `WeChat Pay request to ${path} failed: ${(error as Error).message}`
      )
    }

    // Successful close requests respond with 204 and no body.
    if (response.status === 204) {
      return {} as T
    }

    const payload = await response.json().catch(() => ({}))

    if (!response.ok) {
      const { code, message } = payload as { code?: string; message?: string }
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `WeChat Pay request to ${path} failed: ${code ?? response.status} ${message ?? ""}`.trim(),
        code
      )
    }

    return payload as T
  }
}

export default WechatPayClient
