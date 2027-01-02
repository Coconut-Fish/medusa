import type {
  Alibaba1688ProductInfo,
  Alibaba1688SkuInfo,
} from "../../types/alibaba-1688/product"

const DEFAULT_OPTION_TITLE = "规格"
const DEFAULT_OPTION_VALUE = "默认"

/**
 * The quantities a product carries: the total on-sale amount of the offer and
 * the per-SKU amounts keyed by SKU ID (as string, matching the imported
 * variant SKUs).
 */
export type MappedStockQuantities = {
  defaultQuantity: number | null
  bySkuId: Record<string, number>
}

export function mapStockQuantities(
  productInfo: Alibaba1688ProductInfo
): MappedStockQuantities {
  const bySkuId: Record<string, number> = {}

  for (const sku of productInfo.skuInfos ?? []) {
    const skuId = String(sku.skuId ?? "")
    if (skuId && typeof sku.amountOnSale === "number") {
      bySkuId[skuId] = sku.amountOnSale
    }
  }

  const defaultQuantity =
    typeof productInfo.saleInfo?.amountOnSale === "number"
      ? productInfo.saleInfo.amountOnSale
      : null

  return { defaultQuantity, bySkuId }
}

/**
 * Aggregates the SKU spec attributes (`attrType === "1"`) into Medusa product
 * options. Attribute values are taken in the SKU order and deduplicated.
 * A product without SKU spec attributes gets the default option.
 */
export function mapOptions(
  skus: Alibaba1688SkuInfo[]
): { title: string; values: string[] }[] {
  const optionValues = new Map<string, string[]>()

  for (const sku of skus) {
    const specAttributes = (sku.attributes ?? []).filter(
      (attribute) =>
        (attribute.attrType ?? "1") === "1" &&
        (attribute.attributeValue ?? attribute.customValueName)
    )

    for (const attribute of specAttributes) {
      const title =
        attribute.attributeName ??
        attribute.attributeDisplayName ??
        `attribute_${attribute.attributeID ?? ""}`
      const value =
        attribute.attributeValue ?? attribute.customValueName ?? ""

      const values = optionValues.get(title) ?? []
      if (!values.includes(value)) {
        values.push(value)
      }
      optionValues.set(title, values)
    }
  }

  if (!optionValues.size) {
    return [{ title: DEFAULT_OPTION_TITLE, values: [DEFAULT_OPTION_VALUE] }]
  }

  return [...optionValues.entries()].map(([title, values]) => ({
    title,
    values,
  }))
}

export const DEFAULT_VARIANT_OPTION = {
  title: DEFAULT_OPTION_TITLE,
  value: DEFAULT_OPTION_VALUE,
}
