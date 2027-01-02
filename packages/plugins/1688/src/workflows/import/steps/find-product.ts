import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export const find1688ProductStepId = "find-1688-product"

export type Existing1688Product = {
  id: string
  thumbnail: string | null
  metadata: Record<string, unknown> | null
  images: { url: string }[]
  variants: {
    id: string
    sku: string | null
    metadata: Record<string, unknown> | null
  }[]
  options: {
    id: string
    title: string
  }[]
}

export type Find1688ProductStepInput = {
  offerId: string | number
}

/**
 * Finds the Medusa product an 1688 offer was imported into, by the product's
 * `external_id`. Returns `null` when the offer wasn't imported (or the
 * product was deleted).
 */
export const find1688ProductStep = createStep(
  find1688ProductStepId,
  async (
    input: Find1688ProductStepInput,
    { container }
  ): Promise<StepResponse<Existing1688Product | null>> => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)

    const { data } = await query.graph({
      entity: "product",
      filters: {
        external_id: String(input.offerId),
      },
      fields: [
        "id",
        "thumbnail",
        "metadata",
        "images.id",
        "images.url",
        "variants.id",
        "variants.sku",
        "variants.metadata",
        "options.id",
        "options.title",
      ],
    })

    const product = data[0]
    if (!product) {
      return new StepResponse(null)
    }

    return new StepResponse({
      id: product.id,
      thumbnail: product.thumbnail ?? null,
      metadata: (product.metadata as Record<string, unknown> | null) ?? null,
      images: (product.images ?? []).map((image) => ({ url: image.url })),
      variants: (product.variants ?? []).map((variant) => ({
        id: variant.id,
        sku: variant.sku ?? null,
        metadata: (variant.metadata as Record<string, unknown> | null) ?? null,
      })),
      options: (product.options ?? []).map((option) => ({
        id: option.id,
        title: option.title,
      })),
    })
  }
)
