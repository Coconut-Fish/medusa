import { createHash } from "node:crypto"
import type { Alibaba1688ProductInfo } from "../../types/alibaba-1688/product"

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

/**
 * The subset of a 1688 product payload that the plugin imports. Everything
 * else (status, timestamps, supplier info, videos, ...) is metadata and must
 * not influence the hash, so cosmetic changes on 1688 don't trigger a
 * re-import.
 */
export function normalizeProductPayload(
  productInfo: Alibaba1688ProductInfo
): JsonValue {
  return {
    subject: productInfo.subject ?? null,
    description: productInfo.description ?? null,
    categoryID: String(productInfo.categoryID),
    categoryName: productInfo.categoryName ?? null,
    imagePaths: sortUnique(productInfo.image?.images ?? []).map(String),
    saleInfo: {
      amountOnSale: productInfo.saleInfo?.amountOnSale ?? null,
      minOrderQuantity: productInfo.saleInfo?.minOrderQuantity ?? null,
      quoteType: productInfo.saleInfo?.quoteType ?? null,
      priceRanges: sortPriceRanges(productInfo.saleInfo?.priceRanges),
    },
    shippingInfo: {
      unitWeight: productInfo.shippingInfo?.unitWeight ?? null,
      length: productInfo.shippingInfo?.length ?? null,
      width: productInfo.shippingInfo?.width ?? null,
      height: productInfo.shippingInfo?.height ?? null,
    },
    skuInfos: (productInfo.skuInfos ?? [])
      .map((sku) => ({
        skuId: String(sku.skuId ?? ""),
        attributes: (sku.attributes ?? [])
          .map((attribute) => ({
            id: String(attribute.attributeID ?? ""),
            name: attribute.attributeName ?? null,
            value:
              attribute.attributeValue ?? attribute.customValueName ?? null,
            type: attribute.attrType ?? null,
            imageUrl: attribute.skuImageUrl ?? null,
          }))
          .sort((a, b) => stableCompare(a, b)),
        amountOnSale: sku.amountOnSale ?? null,
        price: sku.price ?? null,
        priceRange: sortPriceRanges(sku.priceRange),
      }))
      .sort((a, b) => stableCompare(a, b)),
  }
}

/**
 * A stable SHA-256 hex hash of the normalized payload. Stable across key
 * insertion order and SKU/attribute order.
 */
export function hashProductPayload(
  productInfo: Alibaba1688ProductInfo
): string {
  return createHash("sha256")
    .update(stableStringify(normalizeProductPayload(productInfo)))
    .digest("hex")
}

function stableStringify(value: JsonValue): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`)
      .join(",")}}`
  }
  return JSON.stringify(value)
}

function stableCompare(a: JsonValue, b: JsonValue): number {
  const aJson = stableStringify(a)
  const bJson = stableStringify(b)
  return aJson < bJson ? -1 : aJson > bJson ? 1 : 0
}

function sortUnique(values: string[]): string[] {
  return [...new Set(values)].sort()
}

function sortPriceRanges(
  ranges?: { startQuantity?: number; price?: number }[]
): JsonValue {
  return (ranges ?? [])
    .filter((range): range is { startQuantity?: number; price: number } =>
      typeof range.price === "number"
    )
    .map((range) => ({
      startQuantity: range.startQuantity ?? 0,
      price: range.price,
    }))
    .sort(
      (a, b) =>
        a.startQuantity - b.startQuantity || a.price - b.price
    )
}
