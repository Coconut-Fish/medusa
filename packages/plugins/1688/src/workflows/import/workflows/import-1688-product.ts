import type { CreateMoneyAmountDTO } from "@medusajs/framework/types"
import type {
  CreateInventoryLevelInput,
  UpdateInventoryLevelInput,
} from "@medusajs/framework/types"
import {
  createWorkflow,
  parallelize,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  batchInventoryItemLevelsWorkflow,
  createProductVariantsWorkflow,
  createProductsWorkflow,
  updateProductVariantsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/core-flows"
import type {
  CreateProductVariantDTO,
  UpsertProductVariantDTO,
} from "@medusajs/framework/types"
import type { Alibaba1688ProductInfo } from "../../../types/alibaba-1688/product"
import type { Alibaba1688ResolvedConfig } from "../../../types/alibaba-1688/options"
import { mapProduct } from "../../../lib/mappers/product"
import type { MappedCategoryLevel } from "../../../lib/mappers/category"
import { find1688ProductStep } from "../steps/find-product"
import { upload1688ImagesStep } from "../steps/upload-images"
import { ensure1688CategoriesStep } from "../steps/ensure-categories"
import { ensure1688ProductOptionsStep } from "../steps/ensure-options"
import { upsert1688MappingStep } from "../steps/upsert-mapping"
import {
  get1688InventoryTargetsStep,
  read1688VariantSkuId,
} from "../steps/inventory-targets"

export type Import1688ProductWorkflowInput = {
  productInfo: Alibaba1688ProductInfo
  config: Alibaba1688ResolvedConfig
  /**
   * The 1688 category chain to ensure, root first.
   */
  categoryChain: MappedCategoryLevel[]
  /**
   * The hash of the normalized payload, computed by the driver.
   */
  payloadHash: string
}

export type Import1688ProductWorkflowOutput = {
  result: "created" | "updated"
  productId: string | null
  warnings: string[]
}

type VariantMatch = UpsertProductVariantDTO & {
  prices?: CreateMoneyAmountDTO[]
}

type VariantCreate = CreateProductVariantDTO & {
  prices?: CreateMoneyAmountDTO[]
}

export const import1688ProductWorkflowId = "import-1688-product"

/**
 * Imports one 1688 offer into Medusa. Creates the product when the offer
 * wasn't imported before, otherwise updates it: scalars, images and metadata
 * go through `updateProductsWorkflow`, SKU variants already imported are
 * updated by SKU, new SKUs are added, and stock levels are written to the
 * configured stock location. Variants created outside the plugin are left
 * untouched, and SKUs removed from 1688 are not deleted.
 */
export const import1688ProductWorkflow = createWorkflow(
  import1688ProductWorkflowId,
  (
    input: WorkflowData<Import1688ProductWorkflowInput>
  ): WorkflowResponse<Import1688ProductWorkflowOutput> => {
    // Config scalars resolved through transforms: plain property drilling
    // into the input inside step literals loses primitives
    const maxImages = transform({ input }, ({ input }) => input.config.maxImages)
    const categoriesEnabled = transform(
      { input },
      ({ input }) => input.config.importCategories
    )
    const stockLocationId = transform(
      { input },
      ({ input }) => input.config.stockLocationId
    )

    const existingProduct = find1688ProductStep({
      offerId: input.productInfo.productID,
    })

    const images = upload1688ImagesStep({
      productInfo: input.productInfo,
      maxImages,
      existingProduct: existingProduct,
    })

    const categoryIds = ensure1688CategoriesStep({
      enabled: categoriesEnabled,
      chain: input.categoryChain,
    })

    const product = transform({ input, images }, ({ input, images }) =>
      mapProduct({
        productInfo: input.productInfo,
        galleryUrls: images.galleryUrls,
        description: images.description,
        config: input.config,
      })
    )

    const ensuredOptions = ensure1688ProductOptionsStep({
      existingProduct: existingProduct,
      options: product.options,
    })

    const createInput = transform(
      { product, categoryIds, existingProduct },
      ({ product, categoryIds, existingProduct }) =>
        existingProduct
          ? null
          : {
              ...product,
              ...(categoryIds.length ? { category_ids: categoryIds } : {}),
            }
    )

    const updateInput = transform(
      {
        input,
        product,
        existingProduct,
        images,
        categoryIds,
        ensuredOptions,
      },
      ({
        input,
        product,
        existingProduct,
        images,
        categoryIds,
        ensuredOptions,
      }) => {
        if (!existingProduct) {
          return null
        }

        // `option_ids` must be the product's complete desired option set:
        // the product module unlinks every existing option missing from the
        // list, so options added in Medusa have to be kept here.
        const optionIds = [
          ...new Set([
            ...(existingProduct.options ?? []).map((option) => option.id),
            ...ensuredOptions.optionIds.filter(
              (id): id is string => Boolean(id)
            ),
          ]),
        ]

        return {
          id: existingProduct.id,
          title: product.title,
          subtitle: product.subtitle,
          description: product.description,
          ...(images.galleryUrls.length
            ? { images: product.images, thumbnail: product.thumbnail }
            : {}),
          metadata: product.metadata,
          weight: product.weight,
          length: product.length,
          width: product.width,
          height: product.height,
          ...(categoryIds.length ? { category_ids: categoryIds } : {}),
          ...(optionIds.length ? { option_ids: optionIds } : {}),
          ...(input.config.syncStatus ? { status: product.status } : {}),
        }
      }
    )

    const { matched, created } = transform(
      { product, existingProduct },
      ({ product, existingProduct }) => {
        const existingBySku = new Map<string, string>()
        for (const variant of existingProduct?.variants ?? []) {
          if (variant.sku) {
            existingBySku.set(variant.sku, variant.id)
          }
        }

        const matched: VariantMatch[] = []
        const created: VariantCreate[] = []

        for (const variant of product.variants) {
          const base = {
            title: variant.title,
            sku: variant.sku,
            options: variant.options,
            prices: variant.prices,
            metadata: variant.metadata,
            manage_inventory: variant.manage_inventory,
          }

          const existingId = existingBySku.get(variant.sku)
          if (existingId) {
            matched.push({ ...base, id: existingId })
          } else if (existingProduct) {
            created.push({ ...base, product_id: existingProduct.id })
          }
        }

        return { matched, created }
      }
    )

    const branchResults = parallelize(
      when({ createInput }, ({ createInput }) => createInput !== null).then(
        () =>
          createProductsWorkflow.runAsStep({
            input: { products: [createInput] },
          })
      ),
      when({ updateInput }, ({ updateInput }) => updateInput !== null).then(
        () =>
          updateProductsWorkflow.runAsStep({
            input: { products: [updateInput] },
          })
      ),
      when(
        { matched },
        ({ matched }) => matched.length > 0
      ).then(() =>
        updateProductVariantsWorkflow.runAsStep({
          input: { product_variants: matched },
        })
      ),
      when(
        { created },
        ({ created }) => created.length > 0
      ).then(() =>
        createProductVariantsWorkflow.runAsStep({
          input: { product_variants: created },
        })
      )
    )

    const variantsForStock = transform(
      { branchResults, product },
      ({ branchResults, product }) => {
        const [createResult, , updatedVariants, createdVariants] =
          branchResults

        // Every variant in `variantsForStock` was just written from
        // `product.variants`, so the 1688 SKU id comes from the mapped
        // metadata, keyed by the variant SKU.
        const skuIdBySku = new Map(
          product.variants.map((variant) => [
            variant.sku,
            read1688VariantSkuId(variant.metadata) ?? null,
          ])
        )

        const withSkuId = (variant: { id: string; sku: string | null }) => ({
          id: variant.id,
          skuId: skuIdBySku.get(variant.sku ?? "") ?? null,
        })

        return [
          ...(createResult?.[0]?.variants ?? []).map(withSkuId),
          ...(updatedVariants ?? []).map(withSkuId),
          ...(createdVariants ?? []).map(withSkuId),
        ]
      }
    )

    when(
      { input, variantsForStock },
      ({ input, variantsForStock }) =>
        input.config.importStock &&
        Boolean(input.config.stockLocationId) &&
        variantsForStock.length > 0
    ).then(() => {
      const inventoryTargets = get1688InventoryTargetsStep({
        variants: variantsForStock,
        stockLocationId: stockLocationId!,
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
                  location_id: input.config.stockLocationId!,
                  stocked_quantity: quantity,
                })
              }
            } else {
              create.push({
                inventory_item_id: target.inventoryItemId,
                location_id: input.config.stockLocationId!,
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

    const outcome = transform(
      { existingProduct, branchResults },
      ({ existingProduct, branchResults }) => {
        const [createResult] = branchResults
        return {
          result: (createResult ? "created" : "updated") as
            | "created"
            | "updated",
          productId: createResult?.[0]?.id ?? existingProduct?.id ?? null,
        }
      }
    )

    upsert1688MappingStep({
      offerId: input.productInfo.productID,
      productId: outcome.productId,
      payloadHash: input.payloadHash,
      result: outcome.result,
      error: null,
    })

    return new WorkflowResponse(
      transform(
        { images, outcome },
        ({ images, outcome }) =>
          ({
            result: outcome.result,
            productId: outcome.productId,
            warnings: images.warnings,
          }) as Import1688ProductWorkflowOutput
      )
    )
  }
)
