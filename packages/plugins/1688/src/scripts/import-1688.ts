import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Logger } from "@medusajs/framework/types"
import type Alibaba1688ModuleService from "../modules/alibaba-1688/service"
import type { Alibaba1688Client } from "../lib/alibaba-1688/client"
import { import1688Offers, type Import1688OfferResult } from "../lib/import-driver"

/**
 * Bulk-imports offers from the 1688 store into Medusa.
 *
 *   npx medusa exec <this script> --all
 *   npx medusa exec <this script> --ids=584051070147,123456789
 *
 * Options:
 *   --all            Import every offer of the store (traversed by ID order).
 *   --ids=a,b,c      Import the given offers.
 *   --status=...     With --all: only offers with this 1688 status (default
 *                    `published`).
 *   --sync-status    Also update the Medusa product status on re-imports.
 *   --no-skip        Re-import offers even when their content didn't change.
 */
export default async function import1688({ container, args }: ExecArgs) {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<Alibaba1688ModuleService>("alibaba_1688")

  const offerIds = await collectOfferIds_(container, service, args)

  if (!offerIds.length) {
    logger.info("No offers to import.")
    return
  }

  logger.info(`Importing ${offerIds.length} offer(s) from 1688...`)

  const results: Import1688OfferResult[] = []
  for (let index = 0; index < offerIds.length; index += 20) {
    const chunk = offerIds.slice(index, index + 20)
    results.push(
      ...(await import1688Offers(container, chunk, {
        skipUnchanged: args.includes("--no-skip") ? false : undefined,
        syncStatus: args.includes("--sync-status") ? true : undefined,
      }))
    )
  }

  const created = results.filter((result) => result.result === "created")
  const updated = results.filter((result) => result.result === "updated")
  const skipped = results.filter((result) => result.result === "skipped")
  const failed = results.filter((result) => result.result === "failed")

  logger.info(
    `Done: ${created.length} created, ${updated.length} updated, ${skipped.length} skipped, ${failed.length} failed`
  )

  for (const result of failed) {
    logger.warn(`  offer ${result.offerId}: ${result.error}`)
  }
}

async function collectOfferIds_(
  container: ExecArgs["container"],
  service: Alibaba1688ModuleService,
  args: string[]
): Promise<string[]> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const idsArg = args.find((arg) => arg.startsWith("--ids="))

  if (idsArg) {
    return idsArg
      .split("=")
      .slice(1)
      .join("=")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
  }

  if (!args.includes("--all")) {
    throw new Error("Pass --all or --ids=a,b,c")
  }

  const status =
    args
      .find((arg) => arg.startsWith("--status="))
      ?.split("=")
      .slice(1)
      .join("=") ?? "published"

  const client = service.getClient()
  const accessToken = await service.getAccessToken()

  const offerIds: string[] = []
  let pageNo = 1

  // The list API allows 20 per page and full traversal is only supported in
  // ID order
  for (;;) {
    const response = await client.listProducts(
      {
        pageNo,
        pageSize: 20,
        orderByCondition: "ID",
        orderByType: "ASC",
        statusList: [status],
      },
      accessToken
    )

    const offers =
      (
        response.result as
          | { pageResult?: { resultList?: { productID: number | string }[] } }
          | undefined
      )?.pageResult?.resultList ?? []

    if (!offers.length) {
      break
    }

    for (const offer of offers) {
      offerIds.push(String(offer.productID))
    }
    logger.info(`Found ${offerIds.length} offer(s) so far...`)
    pageNo += 1
  }

  return offerIds
}
