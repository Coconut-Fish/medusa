import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { Modules } from "@medusajs/framework/utils"
import type { IProductModuleService } from "@medusajs/framework/types"

export const ensure1688ProductOptionsStepId = "ensure-1688-product-options"

export type Ensure1688ProductOptionsStepInput = {
  existingProduct: {
    id: string
    options: { id: string; title: string }[]
  } | null
  options: { title: string; values: string[] }[]
}

export type Ensured1688ProductOptions = {
  /**
   * All option IDs in the mapped order: existing ones by title, plus the
   * newly created ones.
   */
  optionIds: (string | null)[]
  createdOptionIds: string[]
}

/**
 * Creates the product options that the import needs but the existing product
 * doesn't have yet, and returns the full option ID list (existing matched by
 * title, new ones appended). The caller passes the list as the update input's
 * `option_ids`. For new products, `createProductsWorkflow` creates options
 * itself, so this step is a no-op there.
 */
export const ensure1688ProductOptionsStep = createStep(
  ensure1688ProductOptionsStepId,
  async (
    input: Ensure1688ProductOptionsStepInput,
    { container }
  ): Promise<StepResponse<Ensured1688ProductOptions, string[]>> => {
    if (!input.existingProduct) {
      return new StepResponse({ optionIds: [], createdOptionIds: [] }, [])
    }

    const existingByTitle = new Map(
      input.existingProduct.options.map((option) => [option.title, option.id])
    )

    const optionIds: (string | null)[] = []
    const missing: { title: string; values: string[] }[] = []

    for (const option of input.options) {
      const existingId = existingByTitle.get(option.title)
      if (existingId) {
        optionIds.push(existingId)
      } else {
        optionIds.push(null)
        missing.push(option)
      }
    }

    if (!missing.length) {
      return new StepResponse({ optionIds, createdOptionIds: [] }, [])
    }

    const productService = container.resolve<IProductModuleService>(
      Modules.PRODUCT
    )
    const created = await productService.createProductOptions(
      missing.map((option) => ({
        title: option.title,
        values: option.values,
        is_exclusive: true,
      }))
    )

    const createdIds = created.map((option) => option.id)
    let createdIndex = 0
    const filledOptionIds = optionIds.map((id) => id ?? createdIds[createdIndex++])

    return new StepResponse(
      { optionIds: filledOptionIds, createdOptionIds: createdIds },
      createdIds
    )
  },
  async (createdOptionIds, { container }) => {
    if (!createdOptionIds?.length) {
      return
    }

    const productService = container.resolve<IProductModuleService>(
      Modules.PRODUCT
    )
    await productService.deleteProductOptions(createdOptionIds)
  }
)
