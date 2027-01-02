import type { CreateMoneyAmountDTO } from "@medusajs/framework/types"
import type {
  Alibaba1688ProductInfo,
  Alibaba1688SkuInfo,
} from "../../types/alibaba-1688/product"
import type { Alibaba1688ResolvedConfig } from "../../types/alibaba-1688/options"
import { mapOptions, DEFAULT_VARIANT_OPTION } from "./product-attributes"
import { mapPriceRanges } from "./price"

/**
 * One product mapped to the shape `createProductsWorkflow` accepts. The image
 * URLs are already-uploaded file-service URLs, provided by the upload step.
 */
export type MappedVariant = {
  title: string
  sku: string
  options: Record<string, string>
  prices: CreateMoneyAmountDTO[]
  manage_inventory: boolean
  metadata: Record<string, unknown>
}

export type MappedProduct = {
  external_id: string
  handle: string
  title: string
  subtitle: string | null
  description: string | null
  status: Alibaba1688ResolvedConfig["importStatus"]
  images: { url: string }[]
  thumbnail: string | null
  weight: number | null
  length: number | null
  width: number | null
  height: number | null
  metadata: Record<string, unknown>
  options: { title: string; values: string[] }[]
  variants: MappedVariant[]
}

export type MapProductInput = {
  productInfo: Alibaba1688ProductInfo
  /**
   * Uploaded gallery image URLs, in the order of the 1688 gallery.
   */
  galleryUrls: string[]
  /**
   * The description after image rewriting and sanitizing.
   */
  description: string | null
  config: Alibaba1688ResolvedConfig
}

/**
 * Maps a 1688 product to a Medusa product input. Pure function: every 1688
 * specific decision (option aggregation, SKU keys, price ladders, weights)
 * lives here so the workflow only orchestrates.
 */
export function mapProduct(input: MapProductInput): MappedProduct {
  const { productInfo, galleryUrls, description, config } = input
  const productId = String(productInfo.productID)

  const metadata: Record<string, unknown> = {
    _1688: {
      offerId: productId,
      status: productInfo.status ?? null,
      categoryId: String(productInfo.categoryID),
      categoryName: productInfo.categoryName ?? null,
      imagePaths: productInfo.image?.images ?? [],
      videos: [productInfo.mainVedio, productInfo.detailVedio].filter(Boolean),
      importedAt: new Date().toISOString(),
    },
  }

  const shipping = productInfo.shippingInfo
  const skus = productInfo.skuInfos ?? []

  const variants = skus.map((sku) => mapVariant(sku, productInfo, config))
  const options = mapOptions(skus)

  if (!skus.length) {
    // No SKU specs: one default variant priced from the offer price ranges.
    // The product still needs at least one option to pass Medusa's validation.
    variants.push({
      title: productInfo.subject || productId,
      sku: defaultSku(productId),
      options: {
        [DEFAULT_VARIANT_OPTION.title]: DEFAULT_VARIANT_OPTION.value,
      },
      prices: mapPriceRanges(
        productInfo.saleInfo?.priceRanges,
        config.currencyCode
      ),
      manage_inventory: config.importStock,
      metadata: { _1688: { skuId: null } },
    })
    options.length = 0
    options.push({
      title: DEFAULT_VARIANT_OPTION.title,
      values: [DEFAULT_VARIANT_OPTION.value],
    })
  }

  return {
    external_id: productId,
    handle: `1688-${productId}`,
    title: productInfo.subject || productId,
    subtitle: null,
    description: description ?? null,
    status: config.importStatus,
    images: galleryUrls.map((url) => ({ url })),
    thumbnail: galleryUrls[0] ?? null,
    weight: toGrams(shipping?.unitWeight),
    length: shipping?.length ?? null,
    width: shipping?.width ?? null,
    height: shipping?.height ?? null,
    metadata,
    options,
    variants,
  }
}

function mapVariant(
  sku: Alibaba1688SkuInfo,
  productInfo: Alibaba1688ProductInfo,
  config: Alibaba1688ResolvedConfig
): MappedVariant {
  const specAttributes = (sku.attributes ?? []).filter(
    (attribute) => (attribute.attrType ?? "1") === "1"
  )

  const options: Record<string, string> = {}
  const optionValues: string[] = []

  for (const attribute of specAttributes) {
    const title =
      attribute.attributeName ??
      attribute.attributeDisplayName ??
      `attribute_${attribute.attributeID ?? ""}`
    const value = attribute.attributeValue ?? attribute.customValueName

    if (!value) {
      continue
    }

    options[title] = value
    if (!optionValues.includes(value)) {
      optionValues.push(value)
    }
  }

  const skuImageUrl = specAttributes.find(
    (attribute) => attribute.skuImageUrl
  )?.skuImageUrl

  const prices = sku.priceRange?.length
    ? mapPriceRanges(sku.priceRange, config.currencyCode)
    : typeof sku.price === "number"
      ? mapPriceRanges(
          [{ startQuantity: 0, price: sku.price }],
          config.currencyCode
        )
      : []

  return {
    title: optionValues.join(" / ") || String(sku.skuId ?? ""),
    sku: skuKey(sku, productInfo),
    options,
    prices,
    manage_inventory: config.importStock,
    metadata: {
      _1688: {
        skuId: String(sku.skuId ?? ""),
        imageUrl: skuImageUrl ?? null,
        cargoNumber: sku.cargoNumber ?? null,
      },
    },
  }
}

function skuKey(
  sku: Alibaba1688SkuInfo,
  productInfo: Alibaba1688ProductInfo
): string {
  return (
    String(sku.skuId ?? "") ||
    sku.skuCode ||
    sku.cargoNumber ||
    sku.specId ||
    `1688-${String(productInfo.productID)}-${(productInfo.skuInfos ?? []).indexOf(sku)}`
  )
}

function defaultSku(productId: string): string {
  return `1688-${productId}`
}

/**
 * 1688 reports weights in kilograms, Medusa stores grams.
 */
function toGrams(weightKg: number | undefined): number | null {
  return typeof weightKg === "number" ? Math.round(weightKg * 1000) : null
}
