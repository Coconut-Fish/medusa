import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type Alibaba1688ModuleService from "../modules/alibaba-1688/service"
import { sync1688Stock } from "../lib/stock-sync-driver"
import { resolveConfig } from "../lib/config"

export type StockSyncJobConfig = {
  name: string
  schedule: string
}

const JOB_NAME = "sync-1688-stock"
let running = false

/**
 * Periodically syncs the stock of every tracked offer from 1688 into Medusa.
 * Runs when the plugin's `stockSync.enabled` option is true (the default) and
 * a stock location is configured. Read-only towards 1688.
 */
export default async function sync1688StockJob(
  container: MedusaContainer
): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<Alibaba1688ModuleService>("alibaba_1688")

  const options = service.pluginOptions
  const stockSyncEnabled = options.stockSync?.enabled ?? true

  if (!stockSyncEnabled) {
    return
  }

  if (!service.isConfigured) {
    return
  }

  if (!resolveConfig(service.pluginOptions).stockLocationId) {
    return
  }

  if (running) {
    logger.warn?.("1688 stock sync: previous run is still in progress, skipping")
    return
  }

  running = true
  try {
    const results = await sync1688Stock(container)
    const failed = results.filter((result) => result.result === "failed").length
    logger.info?.(
      `1688 stock sync: ${results.length} offer(s) processed` +
        (failed ? `, ${failed} failed` : "")
    )
  } finally {
    running = false
  }
}

export const config = {
  name: JOB_NAME,
  schedule: "*/30 * * * *",
}
