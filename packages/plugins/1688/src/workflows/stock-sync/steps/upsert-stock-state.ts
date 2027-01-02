import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import type Alibaba1688ModuleService from "../../../modules/alibaba-1688/service"

export const upsert1688StockStateStepId = "upsert-1688-stock-state"

export type Upsert1688StockStateStepInput = {
  offerId: string | number
  productId: string | null
  /**
   * False when the offer has no imported Medusa product; the sync then only
   * records the state without touching stock.
   */
  imported: boolean
}

/**
 * Records the outcome of a stock sync on the offer's tracking row.
 */
export const upsert1688StockStateStep = createStep(
  upsert1688StockStateStepId,
  async (
    input: Upsert1688StockStateStepInput,
    { container }
  ): Promise<StepResponse<void>> => {
    const service =
      container.resolve<Alibaba1688ModuleService>("alibaba_1688")

    const [existing] = await service.listMappings({
      offer_id: String(input.offerId),
    })

    const record = {
      offer_id: String(input.offerId),
      product_id: input.productId,
      stock_synced_at: new Date(),
      stock_sync_error: null as string | null,
    }

    if (existing) {
      await service.updateMapping({ id: existing.id, ...record })
    } else if (input.imported) {
      await service.createMapping(record)
    }

    return new StepResponse(void 0)
  }
)
