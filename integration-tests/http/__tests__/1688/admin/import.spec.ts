import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import {
  OFFER_ID,
  build1688ProductInfo,
  create1688StockLocation,
  getRecordedGatewayPaths,
  mock1688Gateway,
} from "../../../../helpers/1688"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer, dbConnection }) => {
    let container: any
    let originalFetch: typeof global.fetch

    beforeEach(async () => {
      container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
    })

    afterEach(() => {
      if (originalFetch) {
        global.fetch = originalFetch
        originalFetch = undefined as any
      }
    })

    it("imports an offer into Medusa, strictly read-only towards 1688", async () => {
      await create1688StockLocation(api, adminHeaders)
      const restore = mock1688Gateway()
      originalFetch = restore

      const response = await api.post(
        `/admin/1688/imports`,
        { product_ids: [OFFER_ID] },
        adminHeaders
      )
      expect(response.status).toEqual(200)
      expect(response.data.results).toHaveLength(1)
      expect(response.data.results[0].result).toEqual("created")
      const productId = response.data.results[0].product_id
      expect(productId).toBeTruthy()

      // Only the read-only APIs may have been called on the gateway
      const paths = getRecordedGatewayPaths()
      expect(paths.length).toBeGreaterThan(0)
      const readOnlyPattern =
        /param2\/1\/(com\.alibaba\.product\/alibaba\.product\.(get($|\/)|list\.get|getByIdList)|com\.alibaba\.product\/alibaba\.category\.get|system\.oauth2\/getToken)/
      for (const path of paths) {
        expect(path).toMatch(readOnlyPattern)
      }

      // The Medusa product exists with the mapped fields
      const products = await api.get(
        `/admin/products?external_id=${OFFER_ID}`,
        adminHeaders
      )
      expect(products.data.products).toHaveLength(1)
      const product = products.data.products[0]

      expect(product.id).toEqual(productId)
      expect(product.title).toEqual("2026春季新款女装碎花连衣裙")
      expect(product.handle).toEqual(`1688-${OFFER_ID}`)
      expect(product.status).toEqual("draft")
      expect(product.weight).toEqual(350)
      expect(product.images.length).toEqual(2)
      expect(product.thumbnail).toBeTruthy()
      expect(product.description).toContain("特价促销")
      expect(product.description).not.toContain("cbu01.alicdn.com")
      expect(product.metadata._1688.offerId).toEqual(OFFER_ID)

      const optionTitles = product.options
        .map((option: any) => option.title)
        .sort()
      expect(optionTitles).toEqual(["尺码", "颜色"])

      expect(product.variants).toHaveLength(2)
      const variant = product.variants.find(
        (v: any) => v.sku === "4469920756190"
      )
      expect(variant.title).toEqual("红色 / S")
      expect(
        Object.fromEntries(
          variant.options.map((option: any) => [
            option.option.title,
            option.value,
          ])
        )
      ).toEqual({ 颜色: "红色", 尺码: "S" })
      const amounts = variant.prices
        .map((price: any) => price.amount)
        .sort((a: number, b: number) => a - b)
      expect(amounts).toEqual([4000, 4500, 4900])

      // The category chain was imported
      const categories = await api.get(
        `/admin/product-categories?limit=50`,
        adminHeaders
      )
      const externalIds = categories.data.product_categories.map(
        (category: any) => category.external_id
      )
      expect(externalIds).toContain("1688-root")
      expect(externalIds).toContain("14")
      expect(externalIds).toContain("1032198")
      expect(externalIds).toContain("122952006")

      // Initial stock was created for the SKUs
      const query = container.resolve("query")
      const { data: links } = await query.graph({
        entity: "product_variant_inventory_item",
        fields: ["variant_id", "inventory_item_id"],
      })
      expect(links.length).toBeGreaterThanOrEqual(2)
      const { data: levels } = await query.graph({
        entity: "inventory_levels",
        fields: ["inventory_item_id", "stocked_quantity"],
      })
      const quantities = levels
        .map((level: any) => level.stocked_quantity)
        .sort((a: number, b: number) => b - a)
      expect(quantities).toEqual([1200, 300])
    })

    it("skips an unchanged offer and updates a changed one without recreating the product", async () => {
      await create1688StockLocation(api, adminHeaders)
      let restore = mock1688Gateway()
      originalFetch = restore

      const first = await api.post(
        `/admin/1688/imports`,
        { product_ids: [OFFER_ID] },
        adminHeaders
      )
      const productId = first.data.results[0].product_id

      const skipped = await api.post(
        `/admin/1688/imports`,
        { product_ids: [OFFER_ID] },
        adminHeaders
      )
      expect(skipped.data.results[0].result).toEqual("skipped")

      // Change the total on-sale amount: the offer must be updated in place
      const base = build1688ProductInfo()
      restore = mock1688Gateway({
        saleInfo: { ...base.saleInfo!, amountOnSale: 999 },
      })
      const updated = await api.post(
        `/admin/1688/imports`,
        { product_ids: [OFFER_ID] },
        adminHeaders
      )
      expect(updated.data.results[0].result).toEqual("updated")
      expect(updated.data.results[0].product_id).toEqual(productId)

      const products = await api.get(
        `/admin/products?external_id=${OFFER_ID}`,
        adminHeaders
      )
      expect(products.data.products).toHaveLength(1)
      expect(products.data.products[0].id).toEqual(productId)
    })

    it("rejects an import request with too many offers", async () => {
      const response = await api
        .post(
          `/admin/1688/imports`,
          { product_ids: Array.from({ length: 21 }, (_, i) => String(i)) },
          adminHeaders
        )
        .catch((e) => e)
      expect(response.response?.status ?? response.status).toEqual(400)
    })
  },
})
