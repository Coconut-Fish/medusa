import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { IProductModuleService } from "@medusajs/framework/types"
import type { MappedCategoryLevel } from "../../../lib/mappers/category"

export const ensure1688CategoriesStepId = "ensure-1688-categories"

export type Ensure1688CategoriesStepInput = {
  enabled: boolean
  /**
   * The category chain to ensure, root first (as built by
   * `buildCategoryChain`).
   */
  chain: MappedCategoryLevel[]
}

/**
 * Ensures every category of the chain exists in Medusa, keyed by
 * `external_id` (the 1688 category ID, `1688-root` for the plugin root), and
 * returns their IDs in chain order. Missing categories are created nested
 * under their predecessor.
 */
export const ensure1688CategoriesStep = createStep(
  ensure1688CategoriesStepId,
  async (
    input: Ensure1688CategoriesStepInput,
    { container }
  ): Promise<StepResponse<string[]>> => {
    if (!input.enabled || !input.chain.length) {
      return new StepResponse([])
    }

    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const productService = container.resolve<IProductModuleService>(
      Modules.PRODUCT
    )

    const externalIds = input.chain.map((level) => level.externalId)
    const { data: existing } = await query.graph({
      entity: "product_category",
      filters: { external_id: externalIds },
      fields: ["id", "external_id"],
    })
    const existingByExternalId = new Map(
      existing.map((category) => [category.external_id, category.id])
    )

    const categoryIds: string[] = []
    let parentId: string | null = null

    for (const level of input.chain) {
      const existingId = existingByExternalId.get(level.externalId)

      if (existingId) {
        categoryIds.push(existingId)
        parentId = existingId
        continue
      }

      const [created] = await productService.createProductCategories([
        {
          name: level.name,
          external_id: level.externalId,
          parent_category_id: parentId,
          is_active: true,
          is_internal: false,
        },
      ])

      categoryIds.push(created.id)
      parentId = created.id
    }

    return new StepResponse(categoryIds)
  }
)
