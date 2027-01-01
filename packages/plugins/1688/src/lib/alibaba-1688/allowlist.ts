import { MedusaError } from "@medusajs/framework/utils"

/**
 * The API definitions this plugin may call. Everything the 1688 product SDK
 * offers that is not listed here is a write operation on the 1688 store, or
 * otherwise out of scope, and `assertReadOnlyApiUri` refuses to send it.
 *
 * `sign` mirrors the official SDK: the OAuth endpoints are not signed (the
 * app secret travels as the `client_secret` parameter instead), the product
 * APIs are signed with HMAC-SHA1.
 *
 * `auth` mirrors the SDK: `alibaba.category.get` needs no access token, the
 * OAuth endpoints either issue one or take it as a parameter, and the product
 * APIs require one.
 */
export type Alibaba1688ApiDefinition = {
  uri: string
  sign: boolean
  auth: boolean
}

export const ALIBABA_1688_READONLY_APIS = {
  productListGet: {
    uri: "1/com.alibaba.product/alibaba.product.list.get",
    sign: true,
    auth: true,
  },
  productGet: {
    uri: "1/com.alibaba.product/alibaba.product.get",
    sign: true,
    auth: true,
  },
  productGetByIdList: {
    uri: "1/com.alibaba.product/alibaba.product.getByIdList",
    sign: true,
    auth: true,
  },
  categoryGet: {
    uri: "1/com.alibaba.product/alibaba.category.get",
    sign: true,
    auth: false,
  },
  oauthGetToken: {
    uri: "1/system.oauth2/getToken",
    sign: false,
    auth: false,
  },
  oauthPostponeToken: {
    uri: "1/system.oauth2/postponeToken",
    sign: false,
    auth: true,
  },
} satisfies Record<string, Alibaba1688ApiDefinition>

const READONLY_API_URIS = new Set(
  Object.values(ALIBABA_1688_READONLY_APIS).map((api) => api.uri)
)

/**
 * Throws unless the API URI is one of the exact read-only APIs above. This is
 * the plugin's hard guarantee that nothing can ever modify the 1688 store:
 * writes never reach the gateway, not even with hand-assembled requests.
 */
export function assertReadOnlyApiUri(apiUri: string): void {
  if (!READONLY_API_URIS.has(apiUri)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Refusing to call the 1688 API "${apiUri}": this plugin is strictly read-only towards 1688 and only allows ${[...READONLY_API_URIS].join(", ")}`
    )
  }
}
