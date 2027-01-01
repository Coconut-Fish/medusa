import type { ProductStatus } from "@medusajs/framework/types"

/**
 * Options accepted by the plugin in `medusa-config.ts`.
 */
export type Alibaba1688PluginOptions = {
  /**
   * The 1688 Open Platform app key.
   */
  appKey?: string
  /**
   * The 1688 Open Platform app secret.
   */
  appSecret?: string
  /**
   * A long-lived refresh token obtained with the `1688-authorize` script.
   * The plugin exchanges it for a short-lived access token on its own, so
   * there's no option for the access token itself.
   */
  refreshToken?: string
  /**
   * Base URL of the 1688 API gateway. Defaults to
   * `https://gw.open.1688.com`. Overridable for tests.
   */
  gatewayUrl?: string
  /**
   * The currency imported prices are stored in. Defaults to `cny`.
   */
  currencyCode?: string
  /**
   * The status imported products get on creation. Defaults to `draft`.
   * Re-importing an existing product never changes its status unless
   * `syncStatus` is enabled on an import run.
   */
  importStatus?: ProductStatus
  /**
   * Whether to import the 1688 category chain as Medusa product categories.
   * Defaults to `true`.
   */
  importCategories?: boolean
  /**
   * Whether to import SKU quantities as stock levels of `stockLocationId`.
   * Defaults to `true`; ignored when no stock location is configured.
   */
  importStock?: boolean
  /**
   * The ID of the stock location imported stock is stored in. Required for
   * stock imports and stock syncs.
   */
  stockLocationId?: string
  /**
   * The maximum number of gallery images imported per product. Defaults to
   * `10`.
   */
  maxImages?: number
  /**
   * Whether to skip products whose imported fields haven't changed since the
   * last import. Defaults to `true`.
   */
  skipUnchanged?: boolean
  /**
   * Whether the scheduled job syncs stock from 1688 into Medusa. Defaults to
   * `true`. The job still requires `stockLocationId` to do anything.
   */
  stockSync?: {
    enabled?: boolean
  }
}

/**
 * The plugin options with defaults applied, as used by the workflows.
 */
export type Alibaba1688ResolvedConfig = {
  currencyCode: string
  importStatus: ProductStatus
  importCategories: boolean
  importStock: boolean
  stockLocationId?: string
  maxImages: number
  skipUnchanged: boolean
  syncStatus: boolean
}
