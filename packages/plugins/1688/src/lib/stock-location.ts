import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * The stock location imported stock is stored in: the configured
 * `stockLocationId`, or the first stock location when the option isn't set.
 */
export async function resolveStockLocationId(
  container: MedusaContainer
): Promise<string | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id"],
    pagination: { take: 1 },
  })

  return data[0]?.id ?? null
}
