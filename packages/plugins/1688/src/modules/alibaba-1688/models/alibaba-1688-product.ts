import { model } from "@medusajs/framework/utils"

/**
 * The import state of one 1688 offer (product). One row per imported offer,
 * keyed by the unique 1688 `productID`:
 *
 * - idempotency: re-importing an offer whose imported fields didn't change
 *   (same `payload_hash`) is skipped,
 * - stock sync: the list API returns at most 20 offers per page, so syncing
 *   iterates the mapping rows instead of the whole 1688 store,
 * - observability: the admin page shows per-offer import and stock-sync
 *   state.
 */
export default model.define(
  { tableName: "alibaba_1688_product", name: "Alibaba1688Product" },
  {
    id: model.id({ prefix: "a1688prod" }).primaryKey(),
    /**
     * The 1688 product ID (`productID` of the offer).
     */
    offer_id: model.text().unique().searchable(),
    /**
     * The ID of the Medusa product the offer was imported into.
     */
    product_id: model.text().nullable(),
    /**
     * Hash of the normalized 1688 payload at the last import. Offers whose
     * hash didn't change are skipped on re-import.
     */
    payload_hash: model.text().nullable(),
    last_imported_at: model.dateTime().nullable(),
    last_import_error: model.text().nullable(),
    last_import_result: model.text().nullable(),
    stock_synced_at: model.dateTime().nullable(),
    stock_sync_error: model.text().nullable(),
    metadata: model.json().nullable(),
  }
)
