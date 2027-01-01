import { MedusaError } from "@medusajs/framework/utils"
import type { Alibaba1688TokenResponse } from "../../types/alibaba-1688/product"
import type { Alibaba1688Client } from "./client"

/**
 * Keeps a 1688 access token and refreshes it with the plugin's refresh token
 * before it expires. The 1688 access token is valid for roughly 10 hours,
 * the refresh token for roughly half a year; refresh responses don't return
 * a new refresh token, so the configured one is kept as-is (postpone it
 * manually with the `1688-authorize` script when it's close to expiring).
 */
export class Alibaba1688TokenManager {
  protected accessToken_?: string
  protected expiresAt_ = 0
  protected refreshing_: Promise<string> | undefined

  constructor(
    protected readonly client_: Alibaba1688Client,
    protected readonly options_: { appKey: string; appSecret: string },
    protected readonly getRefreshToken_: () => string | undefined
  ) {}

  async getAccessToken(): Promise<string> {
    if (this.accessToken_ && Date.now() < this.expiresAt_) {
      return this.accessToken_
    }

    this.refreshing_ ??= this.refresh_().finally(
      () => (this.refreshing_ = undefined)
    )
    return await this.refreshing_
  }

  invalidate(): void {
    this.accessToken_ = undefined
    this.expiresAt_ = 0
  }

  protected async refresh_(): Promise<string> {
    const refreshToken = this.getRefreshToken_()
    if (!refreshToken) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "No 1688 refresh token is configured. Run the `1688-authorize` script once to obtain one, then set it as the plugin's refreshToken option"
      )
    }

    const response = (await this.client_.getOauthToken({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: this.options_.appKey,
      client_secret: this.options_.appSecret,
    })) as Alibaba1688TokenResponse

    if (!response.access_token) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Failed to refresh the 1688 access token: ${response.error_message ?? response.error_description ?? response.error ?? "no access_token in the response"}`
      )
    }

    this.accessToken_ = response.access_token
    this.expiresAt_ = Date.now() + this.tokenTtlMs_(response)

    return this.accessToken_
  }

  /**
   * Computes the refresh interval from the response. `expires_in` is
   * seconds; `expire_time` is documented as a timestamp, accepted in seconds
   * or milliseconds. Everything unknown falls back to a conservative 8 hours,
   * and the token is refreshed 5 minutes before its documented end.
   */
  protected tokenTtlMs_(response: Alibaba1688TokenResponse): number {
    const eightHours = 8 * 60 * 60 * 1000
    const fiveMinutes = 5 * 60 * 1000
    let ttl = eightHours

    if (typeof response.expires_in === "number" && response.expires_in > 0) {
      ttl = response.expires_in * 1000
    } else if (response.expire_time != null) {
      const raw = Number(response.expire_time)
      if (!Number.isNaN(raw) && raw > 0) {
        ttl = raw < 10_000_000_000 ? raw * 1000 - Date.now() : raw - Date.now()
      }
    }

    if (!Number.isFinite(ttl) || ttl <= 0) {
      ttl = eightHours
    }

    return Math.max(ttl - fiveMinutes, fiveMinutes)
  }
}
