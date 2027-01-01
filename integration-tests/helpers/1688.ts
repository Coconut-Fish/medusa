import type { Alibaba1688ProductInfo } from "../../packages/plugins/1688/src/types/alibaba-1688/product"

/**
 * Fixtures and a gateway mock for the 1688 plugin integration tests. The mock
 * serves the read-only APIs the plugin may call (product.get / product.list.get
 * / product.getByIdList / category.get / system.oauth2.getToken) and the image
 * CDN. Any other gateway API makes the request fail loudly, which proves the
 * plugin never calls a write API.
 */

export const OFFER_ID = "584051070147"

export const CATEGORY_INFO: Record<
  string,
  { categoryID: number; name: string; level: number; parentIDs: number[] }
> = {
  "14": { categoryID: 14, name: "服装", level: 1, parentIDs: [0] },
  "1032198": { categoryID: 1032198, name: "女装", level: 2, parentIDs: [14] },
  "122952006": {
    categoryID: 122952006,
    name: "连衣裙",
    level: 3,
    parentIDs: [1032198],
  },
}

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
)

export function build1688ProductInfo(
  overrides: Partial<Alibaba1688ProductInfo> = {}
): Alibaba1688ProductInfo {
  return {
    productID: OFFER_ID,
    productType: "wholesale",
    categoryID: 122952006,
    categoryName: "连衣裙",
    status: "published",
    subject: "2026春季新款女装碎花连衣裙",
    description:
      '<p>特价促销</p><img src="https://cbu01.alicdn.com/img/ibank/desc_1.jpg" />',
    language: "zh_CN",
    image: {
      images: [
        "img/ibank/2014/766/624/1652426667_642119312.jpg",
        "img/ibank/2014/766/624/1652426668_642119313.jpg",
      ],
    },
    skuInfos: [
      {
        skuId: 4469920756190,
        amountOnSale: 1200,
        price: 49,
        priceRange: [
          { startQuantity: 1, price: 49 },
          { startQuantity: 10, price: 45 },
          { startQuantity: 100, price: 40 },
        ],
        attributes: [
          {
            attributeID: 100,
            attributeName: "颜色",
            attributeValue: "红色",
            attrType: "1",
            skuImageUrl: "https://cbu01.alicdn.com/img/ibank/red.jpg",
          },
          {
            attributeID: 101,
            attributeName: "尺码",
            attributeValue: "S",
            attrType: "1",
          },
        ],
      },
      {
        skuId: 4469920756191,
        amountOnSale: 300,
        price: 49,
        attributes: [
          {
            attributeID: 100,
            attributeName: "颜色",
            attributeValue: "红色",
            attrType: "1",
          },
          {
            attributeID: 101,
            attributeName: "尺码",
            attributeValue: "M",
            attrType: "1",
          },
        ],
      },
    ],
    saleInfo: {
      supportOnlineTrade: true,
      quoteType: 1,
      priceRanges: [
        { startQuantity: 1, price: 49 },
        { startQuantity: 10, price: 45 },
      ],
      amountOnSale: 1500,
      unit: "件",
      minOrderQuantity: 2,
    },
    shippingInfo: {
      unitWeight: 0.35,
      length: 20,
      width: 15,
      height: 5,
    },
    ...overrides,
  }
}

const recordedGatewayPaths: string[] = []

export function getRecordedGatewayPaths(): string[] {
  return recordedGatewayPaths
}

export function resetRecordedGatewayPaths(): void {
  recordedGatewayPaths.length = 0
}

/**
 * Installs a mock fetch handling the 1688 gateway and CDN URLs. Returns the
 * original fetch for restoring.
 */
export function mock1688Gateway(
  overrides: Partial<Alibaba1688ProductInfo> = {}
): typeof global.fetch {
  const originalFetch = global.fetch
  resetRecordedGatewayPaths()

  global.fetch = (async (url: any, init: any) => {
    const urlString = String(url)

    if (urlString.includes("1688-gateway.test")) {
      const path = urlString.split("/openapi/")[1] ?? ""
      recordedGatewayPaths.push(path)
      const body = new URLSearchParams(init?.body ?? "")

      if (path.includes("system.oauth2/getToken")) {
        return jsonResponse({
          access_token: "mock-access-token",
          expires_in: 36000,
          refresh_token_timeout: "179d",
        })
      }
      // exact API names: "alibaba.product.getByIdList" and
      // "alibaba.product.list.get" also contain "alibaba.product.get"
      if (path.includes("alibaba.product.getByIdList/")) {
        return jsonResponse({
          productList: [build1688ProductInfo(overrides)],
          success: true,
        })
      }
      if (path.includes("alibaba.product.list.get/")) {
        return jsonResponse({
          result: {
            pageResult: {
              totalRecords: 1,
              resultList: [build1688ProductInfo(overrides)],
            },
          },
          success: true,
        })
      }
      if (path.includes("alibaba.product.get/")) {
        return jsonResponse({ productInfo: build1688ProductInfo(overrides) })
      }
      if (path.includes("alibaba.category.get/")) {
        const categoryID = body.get("categoryID") ?? ""
        const info = CATEGORY_INFO[categoryID]
        return jsonResponse({ succes: true, categoryInfo: info ? [info] : [] })
      }

      throw new Error(`Unexpected gateway API called: ${path}`)
    }

    if (urlString.includes("alicdn.com")) {
      return new Response(PNG_1PX, {
        status: 200,
        headers: { "content-type": "image/png" },
      })
    }

    return originalFetch(url, init)
  }) as typeof global.fetch

  return originalFetch
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

/**
 * Creates the stock location imported stock is stored in.
 */
export async function create1688StockLocation(
  api: { post: (...args: any[]) => Promise<any> },
  adminHeaders: Record<string, unknown>
): Promise<string> {
  const response = await api.post(
    `/admin/stock-locations`,
    { name: "1688 warehouse" },
    adminHeaders
  )
  return response.data.stock_location.id
}
