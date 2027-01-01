import {
  ALIBABA_1688_READONLY_APIS,
  assertReadOnlyApiUri,
  type Alibaba1688ApiDefinition,
} from "./allowlist"
import { signAlibaba1688Request } from "./signature"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Parameters of a read-only API call. Arrays and objects are sent as JSON
 * strings, like the official SDKs do.
 */
export type Alibaba1688RequestParams = Record<string, unknown>

export type Alibaba1688ClientOptions = {
  appKey: string
  appSecret: string
  /**
   * Base URL of the gateway. Defaults to `https://gw.open.1688.com`.
   */
  gatewayUrl?: string
  /**
   * Maximum number of requests started per second. 1688 documents no numeric
   * limit; the client defaults to a conservative 5.
   */
  maxRequestsPerSecond?: number
  timeoutMs?: number
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>

const DEFAULT_GATEWAY = "https://gw.open.1688.com"
const USER_AGENT = "Ocean-SDK-Client"

/**
 * An HTTP client for the read-only 1688 Open Platform APIs this plugin
 * supports. The public methods only cover those APIs; every request passes
 * `assertReadOnlyApiUri`, so nothing that could modify the 1688 store can be
 * sent, even by accident.
 */
export class Alibaba1688Client {
  protected readonly appKey_: string
  protected readonly appSecret_: string
  protected readonly gatewayUrl_: string
  protected readonly minRequestIntervalMs_: number
  protected readonly timeoutMs_: number
  protected readonly fetch_: FetchLike
  protected lastRequestAt_ = 0

  constructor(options: Alibaba1688ClientOptions, fetchImpl?: FetchLike) {
    if (!options.appKey || !options.appSecret) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The 1688 plugin requires appKey and appSecret options"
      )
    }

    this.appKey_ = options.appKey
    this.appSecret_ = options.appSecret
    this.gatewayUrl_ = (
      options.gatewayUrl?.replace(/\/+$/, "") || DEFAULT_GATEWAY
    ).replace(/^http:/, "https:")
    this.minRequestIntervalMs_ = Math.max(
      0,
      Math.ceil(1000 / (options.maxRequestsPerSecond ?? 5))
    )
    this.timeoutMs_ = options.timeoutMs ?? 20_000
    // resolved at call time, so a replaced global fetch (e.g. a test
    // mock) is picked up
    this.fetch_ =
      fetchImpl ?? ((url, init) => fetch(url, init) as Promise<Response>)
  }

  /**
   * Lists the authenticated seller's products, paginated.
   */
  async listProducts(
    params: Alibaba1688RequestParams,
    accessToken: string
  ): Promise<Record<string, unknown>> {
    return await this.request(
      ALIBABA_1688_READONLY_APIS.productListGet,
      params,
      accessToken
    )
  }

  /**
   * Gets one of the seller's own products by ID.
   */
  async getProduct(
    params: Alibaba1688RequestParams,
    accessToken: string
  ): Promise<Record<string, unknown>> {
    return await this.request(
      ALIBABA_1688_READONLY_APIS.productGet,
      params,
      accessToken
    )
  }

  /**
   * Gets several of the seller's own products by ID list.
   */
  async getProductsByIdList(
    params: Alibaba1688RequestParams,
    accessToken: string
  ): Promise<Record<string, unknown>> {
    return await this.request(
      ALIBABA_1688_READONLY_APIS.productGetByIdList,
      params,
      accessToken
    )
  }

  /**
   * Gets one 1688 category by ID (no access token needed).
   */
  async getCategory(
    params: Alibaba1688RequestParams
  ): Promise<Record<string, unknown>> {
    return await this.request(
      ALIBABA_1688_READONLY_APIS.categoryGet,
      params
    )
  }

  /**
   * Exchanges an authorization code or a refresh token for an access token.
   * Not signed, like the official SDK.
   */
  async getOauthToken(
    params: Alibaba1688RequestParams
  ): Promise<Record<string, unknown>> {
    return await this.request(ALIBABA_1688_READONLY_APIS.oauthGetToken, params)
  }

  /**
   * Postpones an expiring refresh token. Not signed; the access token travels
   * as a parameter.
   */
  async postponeOauthToken(
    params: Alibaba1688RequestParams,
    accessToken: string
  ): Promise<Record<string, unknown>> {
    return await this.request(
      ALIBABA_1688_READONLY_APIS.oauthPostponeToken,
      params,
      accessToken
    )
  }

  /**
   * Sends one API request: parameter encoding, signature, throttling and
   * retries are handled here. Retries cover transient failures (network
   * errors, 5xx responses, rate-limit errors) with exponential backoff.
   */
  protected async request(
    api: Alibaba1688ApiDefinition,
    params: Alibaba1688RequestParams = {},
    accessToken?: string,
    retry = 0
  ): Promise<Record<string, unknown>> {
    assertReadOnlyApiUri(api.uri)

    if (api.auth && !accessToken) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `The 1688 API "${api.uri}" requires an access token`
      )
    }

    const form = this.serializeParams_(params)
    if (api.auth && accessToken) {
      form.access_token = accessToken
    }

    const signUrlPath = `param2/${api.uri}/${this.appKey_}`
    if (api.sign) {
      form._aop_signature = signAlibaba1688Request(
        signUrlPath,
        form,
        this.appSecret_
      )
    }

    await this.throttle_()

    let response: Response
    try {
      response = await this.fetch_(`${this.gatewayUrl_}/openapi/${signUrlPath}`, {
        method: "POST",
        headers: {
          "Cache-Control": "no-cache",
          "Connection": "Keep-Alive",
          "User-Agent": USER_AGENT,
        },
        body: new URLSearchParams(form),
        signal: AbortSignal.timeout(this.timeoutMs_),
      })
    } catch (error) {
      if (retry < 2 && this.isTransientFetchError_(error)) {
        await this.backoff_(retry)
        return await this.request(api, params, accessToken, retry + 1)
      }
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Failed to reach the 1688 gateway: ${error instanceof Error ? error.message : String(error)}`
      )
    }

    const body = await this.parseBody_(response)

    if (!response.ok) {
      if (
        retry < 2 &&
        (response.status >= 500 || this.isRateLimitBody_(body))
      ) {
        await this.backoff_(retry)
        return await this.request(api, params, accessToken, retry + 1)
      }
      throw this.apiError_(api, body)
    }

    if (body.success === false) {
      if (retry < 2 && this.isRateLimitBody_(body)) {
        await this.backoff_(retry)
        return await this.request(api, params, accessToken, retry + 1)
      }
      throw this.apiError_(api, body)
    }

    return body
  }

  /**
   * Turns the typed params into the flat string map the form encoding needs.
   * Arrays and objects are JSON-encoded, booleans become lowercase strings.
   * Falsy values are dropped, like the official SDK drops unset attributes.
   */
  protected serializeParams_(
    params: Alibaba1688RequestParams
  ): Record<string, string> {
    const form: Record<string, string> = {}

    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === "" || value === false) {
        continue
      }

      if (typeof value === "string") {
        form[key] = value
      } else if (typeof value === "number") {
        form[key] = String(value)
      } else if (typeof value === "boolean") {
        form[key] = value ? "true" : "false"
      } else {
        form[key] = JSON.stringify(value)
      }
    }

    return form
  }

  protected async throttle_(): Promise<void> {
    if (!this.minRequestIntervalMs_) {
      return
    }

    const elapsed = Date.now() - this.lastRequestAt_
    if (elapsed < this.minRequestIntervalMs_) {
      await new Promise((resolve) =>
        setTimeout(resolve, this.minRequestIntervalMs_ - elapsed)
      )
    }
    this.lastRequestAt_ = Date.now()
  }

  protected async backoff_(retry: number): Promise<void> {
    const base = 500 * Math.pow(2, retry)
    const jitter = Math.floor(Math.random() * 250)
    await new Promise((resolve) => setTimeout(resolve, base + jitter))
  }

  protected isTransientFetchError_(error: unknown): boolean {
    if (error instanceof Error && error.name === "TimeoutError") {
      return true
    }
    const message = String(error)
    return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|network/i.test(
      message
    )
  }

  protected isRateLimitBody_(body: Record<string, unknown>): boolean {
    const code = String(body.error_code ?? body.code ?? "")
    const message = String(body.error_message ?? body.message ?? "")
    return /rate|limit|frequen|流控|频繁/i.test(`${code} ${message}`)
  }

  protected async parseBody_(
    response: Response
  ): Promise<Record<string, unknown>> {
    const text = await response.text()

    try {
      return JSON.parse(text)
    } catch {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `The 1688 gateway returned non-JSON content (status ${response.status}): ${text.slice(0, 200)}`
      )
    }
  }

  protected apiError_(
    api: Alibaba1688ApiDefinition,
    body: Record<string, unknown>
  ): MedusaError {
    const errorCode = String(body.error_code ?? body.code ?? "unknown")
    const errorMessage = String(
      body.error_message ?? body.message ?? body.errorMsg ?? "unknown error"
    )
    const requestId = body.request_id ? ` (request_id: ${body.request_id})` : ""

    return new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `1688 API "${api.uri}" failed: [${errorCode}] ${errorMessage}${requestId}`
    )
  }
}
