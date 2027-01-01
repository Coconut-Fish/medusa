import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type Alibaba1688ModuleService from "../modules/alibaba-1688/service"
import { Alibaba1688Client } from "../lib/alibaba-1688/client"
import type { Alibaba1688TokenResponse } from "../types/alibaba-1688/product"

/**
 * One-time authorization helper for the 1688 plugin.
 *
 * 1. Print the authorization URL and open it in a browser:
 *      npx medusa exec ./src/scripts/1688-authorize.js
 * 2. Approve the access, copy the `code` query parameter from the redirect,
 *    then exchange it:
 *      npx medusa exec ./src/scripts/1688-authorize.js --code=<code>
 * 3. Set the printed refresh token as the plugin's `refreshToken` option.
 *
 * When the refresh token is about to expire, postpone it:
 *      npx medusa exec ./src/scripts/1688-authorize.js --postpone
 */
export default async function authorize1688({
  container,
  args,
}: ExecArgs) {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<Alibaba1688ModuleService>("alibaba_1688")
  const options = service.getPluginOptions()

  if (!options.appKey || !options.appSecret) {
    throw new Error(
      "Set the appKey and appSecret plugin options before authorizing"
    )
  }

  // The script's purpose is to obtain the first refresh token, so it cannot
  // go through `service.getClient()` (guarded on a configured refresh token).
  // The OAuth token APIs need only the app credentials.
  const client = new Alibaba1688Client({
    appKey: options.appKey,
    appSecret: options.appSecret,
    gatewayUrl: options.gatewayUrl,
  })

  const codeArg = args.find((arg) => arg.startsWith("--code="))
  const postpone = args.includes("--postpone")
  const redirectUri =
    args
      .find((arg) => arg.startsWith("--redirect-uri="))
      ?.split("=")
      .slice(1)
      .join("=") ?? "https://localhost/callback"

  if (postpone) {
    const accessToken = await service.getAccessToken()
    const response = (await client.postponeOauthToken(
      {
        client_id: options.appKey,
        client_secret: options.appSecret,
        refresh_token: options.refreshToken,
      },
      accessToken
    )) as Alibaba1688TokenResponse

    logger.info("Postponed the 1688 refresh token.")
    if (response.refresh_token) {
      logger.info(`New refresh token:\n${response.refresh_token}`)
    } else {
      logger.info(
        "The response carried no new refresh token; the configured one stays valid."
      )
    }
    return
  }

  if (codeArg) {
    const code = codeArg.split("=").slice(1).join("=")
    const response = (await client.getOauthToken({
      grant_type: "authorization_code",
      need_refresh_token: true,
      client_id: options.appKey,
      client_secret: options.appSecret,
      redirect_uri: redirectUri,
      code,
    })) as Alibaba1688TokenResponse

    if (!response.access_token || !response.refresh_token) {
      throw new Error(
        `Token exchange failed: ${response.error_description ?? response.error_message ?? response.error ?? "no tokens in the response"}`
      )
    }

    logger.info("Authorization succeeded. Add to your medusa-config.ts:")
    logger.info(`  refreshToken: "${response.refresh_token}"`)
    logger.info(
      `The access token expires at: ${response.expire_time ?? response.expires_in ?? "unknown"}`
    )
    return
  }

  const authorizeUrl = new URL("https://auth.1688.com/oauth/authorize")
  authorizeUrl.searchParams.set("client_id", options.appKey)
  authorizeUrl.searchParams.set("site", "1688")
  authorizeUrl.searchParams.set("redirect_uri", redirectUri)
  authorizeUrl.searchParams.set("state", "medusa-1688-plugin")

  logger.info("1. Open this URL in a browser and approve the access:")
  logger.info(authorizeUrl.toString())
  logger.info(
    "2. Copy the `code` query parameter from the redirect, then run:"
  )
  logger.info(
    `   medusa exec <this script> --code=<code> --redirect-uri=${redirectUri}`
  )
}
