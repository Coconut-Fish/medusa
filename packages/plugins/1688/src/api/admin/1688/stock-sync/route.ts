import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import type {
  Admin1688StockSyncRequest,
  Admin1688StockSyncResponse,
} from "../../../../types/http"
import { sync1688Stock } from "../../../../lib/stock-sync-driver"

/**
 * POST /admin/1688/stock-sync — syncs the stock of the tracked (or the given)
 * offers from 1688 into the configured stock location.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<Admin1688StockSyncRequest>,
  res: MedusaResponse<Admin1688StockSyncResponse>
) => {
  const results = await sync1688Stock(
    req.scope as MedusaContainer,
    req.validatedBody.product_ids
  )

  res.json({
    synced: results.filter((result) => result.result !== "failed").length,
    failed: results.filter((result) => result.result === "failed").length,
    results: results.map((result) => ({
      offer_id: result.offerId,
      result: result.result,
      error: result.error,
    })),
  })
}
