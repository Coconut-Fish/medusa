import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type { Admin1688StatusResponse } from "../../../../types/http"
import type Alibaba1688ModuleService from "../../../../modules/alibaba-1688/service"
import { resolveConfig } from "../../../../lib/config"

/**
 * GET /admin/1688/status — the plugin's configuration, connection and import
 * state, shown at the top of the admin page.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<Admin1688StatusResponse>
) => {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const service =
    req.scope.resolve<Alibaba1688ModuleService>("alibaba_1688")

  const configured = service.isConfigured
  const config = resolveConfig(service.pluginOptions)

  let connected = false
  let connectionError: string | null = null

  if (configured) {
    try {
      const client = service.client
      const accessToken = await service.getAccessToken()
      await client.listProducts(
        { pageNo: 1, pageSize: 1 },
        accessToken
      )
      connected = true
    } catch (error) {
      connectionError =
        error instanceof Error ? error.message : String(error)
      logger.warn?.(
        `1688 admin: connection check failed: ${connectionError}`
      )
    }
  }

  const mappings = await service.listMappings({})

  let lastStockSync: Date | string | null = null
  for (const mapping of mappings) {
    const syncedAt = mapping.stock_synced_at
    if (syncedAt && (!lastStockSync || syncedAt > lastStockSync)) {
      lastStockSync = syncedAt
    }
  }

  res.json({
    configured,
    connected,
    connection_error: connectionError,
    counts: {
      imported: mappings.filter((mapping) => mapping.product_id).length,
      failed: mappings.filter(
        (mapping) => mapping.last_import_result === "failed"
      ).length,
      total_tracked: mappings.length,
    },
    last_stock_sync_at: lastStockSync
      ? new Date(lastStockSync).toISOString()
      : null,
    options: {
      currencyCode: config.currencyCode,
      importStatus: config.importStatus,
      importCategories: config.importCategories,
      importStock: config.importStock,
      stockLocationId: config.stockLocationId ?? null,
      maxImages: config.maxImages,
      skipUnchanged: config.skipUnchanged,
      stockSyncEnabled: service.pluginOptions.stockSync?.enabled ?? true,
    },
  })
}
