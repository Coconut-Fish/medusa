import { mapProduct } from "../product"
import { hashProductPayload, normalizeProductPayload } from "../hash"
import { sampleProductInfo, sampleNoSkuProductInfo } from "../__fixtures__/sample-products"

const config = {
  currencyCode: "cny",
  importStatus: "draft" as const,
  importCategories: true,
  importStock: true,
  maxImages: 10,
  skipUnchanged: true,
  syncStatus: false,
}

describe("mapProduct", () => {
  const mapped = mapProduct({
    productInfo: sampleProductInfo,
    galleryUrls: ["https://files.test/a.jpg", "https://files.test/b.jpg"],
    description: "<p>特价促销</p>",
    config,
  })

  it("maps identity fields", () => {
    expect(mapped.external_id).toEqual("584051070147")
    expect(mapped.handle).toEqual("1688-584051070147")
    expect(mapped.title).toEqual("2026春季新款女装碎花连衣裙")
    expect(mapped.status).toEqual("draft")
  })

  it("maps uploaded gallery images and the thumbnail", () => {
    expect(mapped.images).toEqual([
      { url: "https://files.test/a.jpg" },
      { url: "https://files.test/b.jpg" },
    ])
    expect(mapped.thumbnail).toEqual("https://files.test/a.jpg")
  })

  it("converts kg to grams and keeps cm dimensions", () => {
    expect(mapped.weight).toEqual(350)
    expect(mapped.length).toEqual(20)
    expect(mapped.width).toEqual(15)
    expect(mapped.height).toEqual(5)
  })

  it("creates one variant per SKU with options and price ladder", () => {
    expect(mapped.variants).toHaveLength(2)

    const [first] = mapped.variants
    expect(first.sku).toEqual("4469920756190")
    expect(first.title).toEqual("红色 / S")
    expect(first.options).toEqual({ 颜色: "红色", 尺码: "S" })
    expect(first.manage_inventory).toBe(true)
    expect(first.metadata._1688).toMatchObject({
      skuId: "4469920756190",
      imageUrl: "https://cbu01.alicdn.com/img/ibank/red.jpg",
    })
    expect(first.prices).toEqual([
      { currency_code: "cny", amount: 4900, max_quantity: 9 },
      { currency_code: "cny", amount: 4500, min_quantity: 10, max_quantity: 99 },
      { currency_code: "cny", amount: 4000, min_quantity: 100 },
    ])
  })

  it("aggregates product options from the SKUs", () => {
    expect(mapped.options).toEqual([
      { title: "颜色", values: ["红色"] },
      { title: "尺码", values: ["S", "M"] },
    ])
  })

  it("tracks the 1688 metadata", () => {
    expect(mapped.metadata._1688).toMatchObject({
      offerId: "584051070147",
      status: "published",
      categoryId: "122952006",
      categoryName: "连衣裙",
      imagePaths: sampleProductInfo.image!.images,
    })
  })

  it("creates a default variant for products without SKUs", () => {
    const mapped = mapProduct({
      productInfo: sampleNoSkuProductInfo,
      galleryUrls: [],
      description: null,
      config,
    })

    expect(mapped.options).toEqual([
      { title: "规格", values: ["默认"] },
    ])
    expect(mapped.variants).toHaveLength(1)
    expect(mapped.variants[0]).toMatchObject({
      sku: "1688-123456789",
      options: { 规格: "默认" },
      prices: [{ currency_code: "cny", amount: 350 }],
    })
  })
})

describe("hashProductPayload", () => {
  it("is stable across key and SKU order", () => {
    const reordered = {
      ...sampleProductInfo,
      skuInfos: [...sampleProductInfo.skuInfos!].reverse(),
      saleInfo: {
        amountOnSale: 1500,
        priceRanges: sampleProductInfo.saleInfo!.priceRanges,
        quoteType: 1,
        minOrderQuantity: 2,
        supportOnlineTrade: true,
        unit: "件",
      },
    }

    expect(hashProductPayload(sampleProductInfo)).toEqual(
      hashProductPayload(reordered)
    )
  })

  it("changes when imported content changes", () => {
    const changed = {
      ...sampleProductInfo,
      skuInfos: sampleProductInfo.skuInfos!.map((sku) => ({
        ...sku,
        price: sku.price! + 1,
      })),
    }

    expect(hashProductPayload(changed)).not.toEqual(
      hashProductPayload(sampleProductInfo)
    )
  })

  it("ignores status-only changes", () => {
    const expired = { ...sampleProductInfo, status: "expired" }

    expect(hashProductPayload(expired)).toEqual(
      hashProductPayload(sampleProductInfo)
    )
  })

  it("normalizes into a JSON-safe object", () => {
    const normalized = normalizeProductPayload(
      sampleProductInfo
    ) as Record<string, unknown>
    expect(() => JSON.stringify(normalized)).not.toThrow()
    expect(normalized.skuInfos as unknown[]).toHaveLength(2)
  })
})
