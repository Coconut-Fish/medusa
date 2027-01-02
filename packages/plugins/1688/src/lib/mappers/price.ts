import type { CreateMoneyAmountDTO } from "@medusajs/framework/types"
import type { Alibaba1688PriceRange } from "../../types/alibaba-1688/product"

/**
 * Maps 1688 price ranges (quantity tiers) to Medusa variant prices. The
 * currency amount is stored in the smallest currency unit (cents), the first
 * tier gets no `min_quantity`, and every following tier gets
 * `min_quantity = startQuantity` and `max_quantity = next startQuantity - 1`.
 */
export function mapPriceRanges(
  ranges: Alibaba1688PriceRange[] | undefined,
  currencyCode: string
): CreateMoneyAmountDTO[] {
  const tiers = (ranges ?? [])
    .filter((range) => typeof range.price === "number")
    .map((range) => ({
      startQuantity: range.startQuantity ?? 0,
      price: range.price!,
    }))
    .sort((a, b) => a.startQuantity - b.startQuantity)

  return tiers.map((tier, index) => {
    const next = tiers[index + 1]

    return {
      currency_code: currencyCode,
      amount: toCents(tier.price),
      ...(tier.startQuantity > 1 ? { min_quantity: tier.startQuantity } : {}),
      ...(next && next.startQuantity > tier.startQuantity + 1
        ? { max_quantity: next.startQuantity - 1 }
        : {}),
    }
  })
}

export function toCents(amount: number): number {
  return Math.round(amount * 100)
}
