import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import { sync1688StockWorkflow } from "../workflows/stock-sync/workflows/sync-1688-stock"
import { resolveStockLocationId } from "./stock-location"
import { resolveConfig } from "./config"
import type Alibaba1688ModuleService from "../modules/alibaba-1688/service"
import type { Alibaba1688ProductInfo } from "../types/alibaba-1688/product"
import type { Alibaba1688Client } from "./alibaba-1688/client"

export type Sync1688StockResult = {
  offerId: string
  result: "synced" | "skipped" | "failed"
  error: string | null
}

/**
 * The stock sync driver: iterates the plugin's tracking rows (so the 20-per
 * page list API never needs a full-store traversal), refetches the offers
 * from 1688 in batches of 20 and runs the sync workflow per offer. Failures
 * are isolated per offer.
 */
export async function sync1688Stock(
  container: MedusaContainer,
  offerIds?: string[]
): Promise<Sync1688StockResult[]> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<Alibaba1688ModuleService>("alibaba_1688")

  if (!resolveConfig(service.pluginOptions).stockLocationId) {
    const resolved = await resolveStockLocationId(container)
    if (!resolved) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The 1688 stock sync requires the stockLocationId plugin option or at least one stock location"
      )
    }
  }

  const client = service.client
  const accessToken = await service.getAccessToken()

  const mappings = offerIds?.length
    ? await service.listMappings({ offer_id: offerIds })
    : await service.listMappings({})
  const trackedOfferIds = mappings.map((mapping) => mapping.offer_id)

  const results: Sync1688StockResult[] = []

  for (let offset = 0; offset < trackedOfferIds.length; offset += 20) {
    const chunk = trackedOfferIds.slice(offset, offset + 20)
    const response = await client.getProductsByIdList(
      { productIdList: chunk },
      accessToken
    )

    const products = (response.productList ?? []) as Alibaba1688ProductInfo[]

    for (const productInfo of products) {
      const offerId = String(productInfo.productID)
      results.push(
        await syncOffer_(container, logger, service, productInfo)
      )
    }

    // Offers whose detail is missing from the batch response
    const returned = new Set(products.map((product) => String(product.productID)))
    for (const offerId of chunk) {
      if (!returned.has(offerId)) {
        logger.warn?.(`1688 stock sync: offer ${offerId} no longer exists on 1688`)
        results.push({
          offerId,
          result: "skipped",
          error: "offer not found on 1688",
        })
      }
    }
  }

  return results
}

async function syncOffer_(
  container: MedusaContainer,
  logger: Logger,
  service: Alibaba1688ModuleService,
  productInfo: Alibaba1688ProductInfo
): Promise<Sync1688StockResult> {
  const offerId = String(productInfo.productID)

  try {
    const stockLocationId =
      resolveConfig(service.pluginOptions).stockLocationId ??
      (await resolveStockLocationId(container))

    if (!stockLocationId) {
      return {
        offerId,
        result: "failed",
        error: "no stock location configured or available",
      }
    }
    const { result } = await sync1688StockWorkflow(container).run({
      input: { productInfo, stockLocationId },
    })

    return { offerId, result: result.result, error: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error?.(`1688 stock sync: offer ${offerId} failed: ${message}`)

    const [existing] = await service.listMappings({
      offer_id: offerId,
    })
    if (existing) {
      await service.updateMapping({
        id: existing.id,
        stock_sync_error: message.slice(0, 1000),
      })
    }

    return { offerId, result: "failed", error: message }
  }
}
