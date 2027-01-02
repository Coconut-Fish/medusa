import {
  createWorkflow,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { batchInventoryItemLevelsWorkflow } from "@medusajs/core-flows"
import type { CreateInventoryLevelInput, UpdateInventoryLevelInput } from "@medusajs/framework/types"
import type { Alibaba1688ProductInfo } from "../../../types/alibaba-1688/product"
import { find1688ProductStep } from "../../import/steps/find-product"
import {
  get1688InventoryTargetsStep,
  read1688VariantSkuId,
} from "../../import/steps/inventory-targets"
import { upsert1688StockStateStep } from "../steps/upsert-stock-state"

export type Sync1688StockWorkflowInput = {
  productInfo: Alibaba1688ProductInfo
  stockLocationId: string
}

export type Sync1688StockWorkflowOutput = {
  result: "synced" | "skipped"
  productId: string | null
}

export const sync1688StockWorkflowId = "sync-1688-stock"

/**
 * Syncs the stock of one imported offer into Medusa: matches the offer's SKU
 * quantities to the imported variants and creates or updates the inventory
 * levels at the configured stock location. Variants without a matching 1688
 * SKU (created in Medusa) are left untouched.
 */
export const sync1688StockWorkflow = createWorkflow(
  sync1688StockWorkflowId,
  (
    input: WorkflowData<Sync1688StockWorkflowInput>
  ): WorkflowResponse<Sync1688StockWorkflowOutput> => {
    const existingProduct = find1688ProductStep({
      offerId: input.productInfo.productID,
    })

    const stockResult = when(
      { existingProduct },
      ({ existingProduct }) =>
        existingProduct !== null && existingProduct.variants.length > 0
    ).then(() => {
      // Variants created outside the plugin (no `_1688` metadata) are left
      // untouched: they never become inventory targets.
      const variants = transform(
        { existingProduct },
        ({ existingProduct }) =>
          (existingProduct?.variants ?? [])
            .map((variant) => ({
              id: variant.id,
              skuId: read1688VariantSkuId(variant.metadata),
            }))
            .filter(
              (
                variant
              ): variant is { id: string; skuId: string | null } =>
                variant.skuId !== undefined
            )
      )

      const inventoryTargets = get1688InventoryTargetsStep({
        variants,
        stockLocationId: input.stockLocationId,
      })

      const levelsInput = transform(
        { input, inventoryTargets },
        ({ input, inventoryTargets }) => {
          const bySkuId = new Map<string, number>()
          for (const sku of input.productInfo.skuInfos ?? []) {
            const skuId = String(sku.skuId ?? "")
            if (skuId && typeof sku.amountOnSale === "number") {
              bySkuId.set(skuId, sku.amountOnSale)
            }
          }
          const defaultQuantity =
            typeof input.productInfo.saleInfo?.amountOnSale === "number"
              ? input.productInfo.saleInfo.amountOnSale
              : null

          const create: CreateInventoryLevelInput[] = []
          const update: UpdateInventoryLevelInput[] = []

          for (const target of inventoryTargets) {
            // `null` skuId is the plugin's default variant of a no-spec
            // offer: it gets the offer-level quantity. An empty-string skuId
            // (1688 sent no usable id) matches nothing.
            const quantity =
              target.variantSkuId === null
                ? defaultQuantity
                : target.variantSkuId
                  ? bySkuId.get(target.variantSkuId)
                  : null

            if (quantity === null || quantity === undefined) {
              continue
            }

            if (target.levelId) {
              if (target.stockedQuantity !== quantity) {
                update.push({
                  id: target.levelId,
                  inventory_item_id: target.inventoryItemId,
                  location_id: input.stockLocationId,
                  stocked_quantity: quantity,
                })
              }
            } else {
              create.push({
                inventory_item_id: target.inventoryItemId,
                location_id: input.stockLocationId,
                stocked_quantity: quantity,
              })
            }
          }

          return { create, update }
        }
      )

      return batchInventoryItemLevelsWorkflow.runAsStep({
        input: levelsInput,
      })
    })

    upsert1688StockStateStep({
      offerId: input.productInfo.productID,
      productId: transform(
        { existingProduct },
        ({ existingProduct }) => existingProduct?.id ?? null
      ),
      imported: transform(
        { existingProduct },
        ({ existingProduct }) => existingProduct !== null
      ),
    })

    return new WorkflowResponse(
      transform(
        { existingProduct, stockResult },
        ({ existingProduct }) =>
          ({
            result: existingProduct ? "synced" : "skipped",
            productId: existingProduct?.id ?? null,
          }) as Sync1688StockWorkflowOutput
      )
    )
  }
)
