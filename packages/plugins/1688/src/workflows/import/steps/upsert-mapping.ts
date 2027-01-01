import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import type Alibaba1688ModuleService from "../../../modules/alibaba-1688/service"

export const upsert1688MappingStepId = "upsert-1688-mapping"

export type Upsert1688MappingStepInput = {
  offerId: string | number
  productId: string | null
  payloadHash: string | null
  result: "created" | "updated" | "skipped"
  error: string | null
}

/**
 * Creates or updates the plugin's tracking row for one offer, recording the
 * Medusa product ID, the imported payload's hash and the import outcome.
 */
export const upsert1688MappingStep = createStep(
  upsert1688MappingStepId,
  async (
    input: Upsert1688MappingStepInput,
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
      payload_hash: input.payloadHash,
      last_imported_at: new Date(),
      last_import_error: input.error,
      last_import_result: input.result,
    }

    if (existing) {
      await service.updateMapping({ id: existing.id, ...record })
    } else {
      await service.createMapping(record)
    }

    return new StepResponse(void 0)
  }
)
