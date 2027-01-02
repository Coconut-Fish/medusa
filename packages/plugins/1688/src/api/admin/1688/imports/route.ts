import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import type {
  Admin1688ImportRequest,
  Admin1688ImportResponse,
} from "../../../../types/http"
import { import1688Offers } from "../../../../lib/import-driver"

/**
 * POST /admin/1688/imports — imports the given offers into Medusa, one
 * workflow run per offer, failures isolated.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<Admin1688ImportRequest>,
  res: MedusaResponse<Admin1688ImportResponse>
) => {
  const results = await import1688Offers(
    req.scope as MedusaContainer,
    req.validatedBody.product_ids,
    {
      skipUnchanged: req.validatedBody.skip_unchanged,
      syncStatus: req.validatedBody.sync_status,
    }
  )

  res.json({
    results: results.map((result) => ({
      offer_id: result.offerId,
      result: result.result,
      product_id: result.productId,
      error: result.error,
    })),
  })
}
