import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import {
  buildCategoryChain,
  hashProductPayload,
} from "./mappers"
import { resolveConfig } from "./config"
import { import1688ProductWorkflow } from "../workflows/import/workflows/import-1688-product"
import { resolveStockLocationId } from "./stock-location"
import type Alibaba1688ModuleService from "../modules/alibaba-1688/service"
import type { Alibaba1688ResolvedConfig } from "../types/alibaba-1688/options"
import type {
  Alibaba1688CategoryGetResponse,
  Alibaba1688CategoryInfo,
  Alibaba1688ProductInfo,
} from "../types/alibaba-1688/product"
import type { Alibaba1688Client } from "./alibaba-1688/client"

export type Import1688OfferResult = {
  offerId: string
  result: "created" | "updated" | "skipped" | "failed"
  productId: string | null
  error: string | null
  warnings?: string[]
}

export type Import1688Options = Partial<Alibaba1688ResolvedConfig>

/**
 * The import driver: fetches the offers' details from 1688 (read-only),
 * resolves the category chains, skips unchanged offers and runs the import
 * workflow per offer. Failures are isolated: one broken offer doesn't stop
 * the rest.
 */
export async function import1688Offers(
  container: MedusaContainer,
  offerIds: string[],
  overrides: Import1688Options = {}
): Promise<Import1688OfferResult[]> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<Alibaba1688ModuleService>("alibaba_1688")

  const config = resolveConfig(service.pluginOptions, overrides)
  const client = service.client
  const accessToken = await service.getAccessToken()

  if (config.importStock && !config.stockLocationId) {
    config.stockLocationId =
      (await resolveStockLocationId(container)) ?? undefined
  }

  const mappings = await service.listMappings({
    offer_id: offerIds,
  })
  const hashByOfferId = new Map(
    mappings.map((mapping) => [mapping.offer_id, mapping.payload_hash])
  )

  const categoryCache = new Map<string, Alibaba1688CategoryInfo>()
  const results: Import1688OfferResult[] = []

  for (const offerId of offerIds) {
    results.push(
      await importOffer_(container, logger, {
        client,
        accessToken,
        offerId,
        config,
        knownHash: hashByOfferId.get(offerId) ?? null,
        categoryCache,
        service,
      })
    )
  }

  return results
}

async function importOffer_(
  container: MedusaContainer,
  logger: Logger,
  context: {
    client: Alibaba1688Client
    accessToken: string
    offerId: string
    config: Alibaba1688ResolvedConfig
    knownHash: string | null
    categoryCache: Map<string, Alibaba1688CategoryInfo>
    service: Alibaba1688ModuleService
  }
): Promise<Import1688OfferResult> {
  const { client, accessToken, offerId, config } = context

  try {
    const detail = await client.getProduct({ productID: offerId }, accessToken)
    const productInfo = detail.productInfo as Alibaba1688ProductInfo | undefined

    if (!productInfo) {
      throw new Error("The 1688 API returned no productInfo for this offer")
    }

    const payloadHash = hashProductPayload(productInfo)

    if (config.skipUnchanged && context.knownHash === payloadHash) {
      return { offerId, result: "skipped", productId: null, error: null }
    }

    const categoryChain = await loadCategoryChain_(
      client,
      productInfo.categoryID,
      productInfo.categoryName,
      context.categoryCache
    )

    const { result } = await import1688ProductWorkflow(container).run({
      input: {
        productInfo,
        config,
        categoryChain,
        payloadHash,
      },
    })

    logger.info?.(
      `1688 import: offer ${offerId} ${result.result}` +
        (result.warnings.length
          ? ` (${result.warnings.length} warning(s))`
          : "")
    )

    return {
      offerId,
      result: result.result,
      productId: result.productId,
      error: null,
      warnings: result.warnings,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logger.error?.(`1688 import: offer ${offerId} failed: ${message}`)

    await recordImportError_(context.service, offerId, message).catch(() => {})

    return { offerId, result: "failed", productId: null, error: message }
  }
}

async function loadCategoryChain_(
  client: Alibaba1688Client,
  categoryId: number | string,
  categoryName: string | undefined,
  cache: Map<string, Alibaba1688CategoryInfo>
) {
  // Walk up from the leaf, caching every level (the API answers one category
  // per call, with its parent IDs)
  let currentId = String(categoryId)
  const visited = new Set<string>()

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)

    if (!cache.has(currentId)) {
      const response = (await client.getCategory({
        categoryID: currentId,
      })) as Alibaba1688CategoryGetResponse
      const info = response.categoryInfo?.find(
        (category) => String(category.categoryID) === currentId
      )
      if (!info) {
        break
      }
      cache.set(currentId, info)
    }

    const info = cache.get(currentId)!
    const parentId = info.parentIDs?.length
      ? String(info.parentIDs[info.parentIDs.length - 1])
      : ""
    currentId = !parentId || parentId === "0" ? "" : parentId
  }

  return buildCategoryChain(categoryId, categoryName, (id) => cache.get(id))
}

async function recordImportError_(
  service: Alibaba1688ModuleService,
  offerId: string,
  message: string
): Promise<void> {
  const [existing] = await service.listMappings({
    offer_id: offerId,
  })

  const record = {
    offer_id: offerId,
    last_import_error: message.slice(0, 1000),
    last_import_result: "failed",
    last_imported_at: new Date(),
  }

  if (existing) {
    await service.updateMapping({ id: existing.id, ...record })
  } else {
    await service.createMapping(record)
  }
}
