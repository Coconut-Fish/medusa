import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type {
  Admin1688Product,
  Admin1688ProductListResponse,
} from "../../../../types/http"
import type Alibaba1688ModuleService from "../../../../modules/alibaba-1688/service"
import type { Alibaba1688ProductInfo } from "../../../../types/alibaba-1688/product"
import { alibaba1688ImageUrl } from "../../../../workflows/import/steps/upload-images"

type MedusaProductSummary = {
  id: string
  external_id: string
  title: string
  status: string
  thumbnail: string | null
  handle: string
}

/**
 * GET /admin/1688/products — the seller's 1688 offers, merged with the
 * plugin's import state. Read-only towards 1688.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<Admin1688ProductListResponse>
) => {
  const service =
    req.scope.resolve<Alibaba1688ModuleService>("alibaba_1688")

  const query = req.query as {
    offset?: string
    limit?: string
    keyword?: string
    status?: string
  }
  const limit = Math.min(Math.max(Number(query.limit ?? 20), 1), 20)
  const offset = Math.max(Number(query.offset ?? 0), 0)
  const pageNo = Math.floor(offset / limit) + 1

  const client = service.getClient()
  const accessToken = await service.getAccessToken()

  const response = await client.listProducts(
    {
      pageNo,
      pageSize: limit,
      orderByCondition: "ID",
      orderByType: "DESC",
      ...(query.keyword ? { subjectKey: query.keyword } : {}),
      ...(query.status ? { statusList: [query.status] } : {}),
    },
    accessToken
  )

  const pageResult = (
    response.result as
      | {
          pageResult?: {
            totalRecords?: number
            resultList?: Alibaba1688ProductInfo[]
          }
        }
      | undefined
  )?.pageResult
  const offers = pageResult?.resultList ?? []
  const total = pageResult?.totalRecords ?? 0

  const offerIds = offers.map((offer) => String(offer.productID))

  const mappings = offerIds.length
    ? await service.listMappings({ offer_id: offerIds })
    : []
  const mappingByOfferId = new Map(
    mappings.map((mapping) => [mapping.offer_id, mapping])
  )

  const query_ = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const medusaProducts: MedusaProductSummary[] = []
  if (offerIds.length) {
    const { data } = await query_.graph({
      entity: "product",
      filters: { external_id: offerIds },
      fields: [
        "id",
        "external_id",
        "title",
        "status",
        "thumbnail",
        "handle",
      ],
    })
    medusaProducts.push(...(data as unknown as MedusaProductSummary[]))
  }
  const medusaByExternalId = new Map(
    medusaProducts.map((product) => [product.external_id, product])
  )

  const products: Admin1688Product[] = offers.map((offer) => {
    const offerId = String(offer.productID)
    const mapping = mappingByOfferId.get(offerId)
    const medusaProduct = medusaByExternalId.get(offerId)
    const imagePaths = offer.image?.images ?? []

    return {
      offer_id: offerId,
      subject: offer.subject ?? null,
      image_url: imagePaths.length
        ? alibaba1688ImageUrl(imagePaths[0])
        : null,
      price_range: formatPriceRange_(offer),
      status: offer.status ?? null,
      category_name: offer.categoryName ?? null,
      medusa_product: medusaProduct
        ? {
            id: medusaProduct.id,
            title: medusaProduct.title,
            status: medusaProduct.status,
            thumbnail: medusaProduct.thumbnail ?? null,
            handle: medusaProduct.handle,
          }
        : null,
      import_state: {
        result: mapping?.last_import_result ?? null,
        imported_at: mapping?.last_imported_at
          ? new Date(mapping.last_imported_at).toISOString()
          : null,
        error: mapping?.last_import_error ?? null,
        payload_hash: mapping?.payload_hash ?? null,
      },
      stock_state: {
        synced_at: mapping?.stock_synced_at
          ? new Date(mapping.stock_synced_at).toISOString()
          : null,
        error: mapping?.stock_sync_error ?? null,
      },
    }
  })

  res.json({
    products,
    count: total,
    offset,
    limit,
  })
}

function formatPriceRange_(offer: Record<string, unknown>): string | null {
  const ranges = (
    (offer.saleInfo as { priceRanges?: { startQuantity?: number; price?: number }[] })
      ?.priceRanges ?? []
  )
    .filter((range) => typeof range.price === "number")
    .sort((a, b) => (a.startQuantity ?? 0) - (b.startQuantity ?? 0))

  if (!ranges.length) {
    const price = (offer.saleInfo as { price?: number })?.price
    return typeof price === "number" ? `¥${price}` : null
  }

  const prices = ranges.map((range) => `¥${range.price}`)
  return [...new Set(prices)].join(" - ")
}
