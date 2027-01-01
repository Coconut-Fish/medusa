import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export const get1688InventoryTargetsStepId = "get-1688-inventory-targets"

export type Get1688InventoryTargetsStepInput = {
  variants: InventoryVariant[]
  stockLocationId: string
}

export type InventoryVariant = {
  id: string
  /**
   * The 1688 SKU id stored in the variant's `_1688` metadata. `null` for the
   * plugin's default variant of a no-spec offer. Variants created outside
   * the plugin (no `_1688` metadata) are dropped before this step.
   */
  skuId: string | null
}

export type InventoryTarget = {
  variantId: string
  /**
   * The variant's 1688 SKU id, echoed from the input so quantities can be
   * matched.
   */
  variantSkuId: string | null
  inventoryItemId: string
  /**
   * The existing level ID when the item is stocked at the location already.
   */
  levelId: string | null
  stockedQuantity: number | null
}

/**
 * The 1688 SKU id stored in a variant's `_1688` metadata: `null` for the
 * plugin's default variant of a no-spec offer, the SKU id otherwise (empty
 * when 1688 sent none). `undefined` for variants without plugin metadata,
 * i.e. created outside the plugin.
 */
export function read1688VariantSkuId(
  metadata: Record<string, unknown> | null
): string | null | undefined {
  const data = metadata?._1688 as { skuId?: unknown } | undefined
  if (!data || typeof data !== "object") {
    return undefined
  }
  if (data.skuId === null) {
    return null
  }
  return typeof data.skuId === "string" ? data.skuId : undefined
}

/**
 * Resolves the inventory items of the given variants (the product ↔ inventory
 * link) and their existing levels at the configured stock location, so the
 * caller can create or update levels in one batch.
 */
export const get1688InventoryTargetsStep = createStep(
  get1688InventoryTargetsStepId,
  async (
    input: Get1688InventoryTargetsStepInput,
    { container }
  ): Promise<StepResponse<InventoryTarget[]>> => {
    if (!input.variants.length) {
      return new StepResponse([])
    }

    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const variantIds = input.variants.map((variant) => variant.id)

    const { data: links } = await query.graph({
      entity: "product_variant_inventory_item",
      fields: ["variant_id", "inventory_item_id"],
      filters: { variant_id: variantIds },
    })

    const skuIdByVariantId = new Map(
      input.variants.map((variant) => [variant.id, variant.skuId])
    )
    const inventoryItemIds = [
      ...new Set(links.map((link) => link.inventory_item_id)),
    ]

    const levelsByItemId = new Map<
      string,
      { id: string; stocked_quantity: number }
    >()
    if (inventoryItemIds.length) {
      const { data: levels } = await query.graph({
        entity: "inventory_levels",
        fields: ["id", "inventory_item_id", "stocked_quantity"],
        filters: {
          inventory_item_id: inventoryItemIds,
          location_id: input.stockLocationId,
        },
      })
      for (const level of levels) {
        levelsByItemId.set(level.inventory_item_id, {
          id: level.id,
          stocked_quantity: level.stocked_quantity,
        })
      }
    }

    const targets: InventoryTarget[] = []
    for (const link of links) {
      const level = levelsByItemId.get(link.inventory_item_id)
      targets.push({
        variantId: link.variant_id,
        variantSkuId: skuIdByVariantId.get(link.variant_id) ?? null,
        inventoryItemId: link.inventory_item_id,
        levelId: level?.id ?? null,
        stockedQuantity: level?.stocked_quantity ?? null,
      })
    }

    return new StepResponse(targets)
  }
)
