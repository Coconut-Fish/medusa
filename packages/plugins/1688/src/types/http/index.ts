import type { Alibaba1688ProductInfo } from "../alibaba-1688/product"

/**
 * One offer as shown in the admin product list. It merges the 1688 list item
 * with the plugin's import state (`products` rows).
 */
export type Admin1688Product = {
  offer_id: string
  subject: string | null
  image_url: string | null
  price_range: string | null
  status: string | null
  category_name: string | null
  /**
   * The linked Medusa product, when the offer was imported.
   */
  medusa_product: {
    id: string
    title: string
    status: string
    thumbnail: string | null
    handle: string
  } | null
  import_state: {
    result: string | null
    imported_at: string | null
    error: string | null
    payload_hash: string | null
  }
  stock_state: {
    synced_at: string | null
    error: string | null
  }
}

export type Admin1688ProductListParams = {
  offset?: number
  limit?: number
  /**
   * Filters the 1688 list by the product subject.
   */
  keyword?: string
  /**
   * Filters the 1688 list by 1688 status, e.g. `published`.
   */
  status?: string
}

export type Admin1688ProductListResponse = {
  products: Admin1688Product[]
  count: number
  offset: number
  limit: number
}

export type Admin1688StatusResponse = {
  configured: boolean
  connected: boolean
  connection_error: string | null
  counts: {
    imported: number
    failed: number
    total_tracked: number
  }
  last_stock_sync_at: string | null
  options: {
    currencyCode: string
    importStatus: string
    importCategories: boolean
    importStock: boolean
    stockLocationId: string | null
    maxImages: number
    skipUnchanged: boolean
    stockSyncEnabled: boolean
  }
}

export type Admin1688ImportRequest = {
  /**
   * The 1688 offer IDs to import. At most 20 per request, mirroring the
   * list API's page size.
   */
  product_ids: string[]
  skip_unchanged?: boolean
  /**
   * Whether to also update the Medusa product status to the configured
   * `importStatus` on re-import. Defaults to false.
   */
  sync_status?: boolean
}

export type Admin1688ImportResponse = {
  results: {
    offer_id: string
    result: "created" | "updated" | "skipped" | "failed"
    product_id: string | null
    error: string | null
  }[]
}

export type Admin1688StockSyncRequest = {
  /**
   * Restricts the sync to these offer IDs. Defaults to every tracked offer.
   */
  product_ids?: string[]
}

export type Admin1688StockSyncResponse = {
  synced: number
  failed: number
  results: {
    offer_id: string
    result: "synced" | "failed" | "skipped"
    error: string | null
  }[]
}

/**
 * The raw 1688 list item carried in admin responses for display purposes.
 */
export type Admin1688RawProduct = Partial<Alibaba1688ProductInfo>
