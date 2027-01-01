import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import {
  OFFER_ID,
  build1688ProductInfo,
  create1688StockLocation,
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

    async function importOffer() {
      await create1688StockLocation(api, adminHeaders)
      const restore = mock1688Gateway()
      originalFetch = restore
      await api.post(
        `/admin/1688/imports`,
        { product_ids: [OFFER_ID] },
        adminHeaders
      )
    }

    it("syncs stock quantities from 1688 into the stock location", async () => {
      await importOffer()

      const query = container.resolve("query")

      const getLevels = async () => {
        const { data: levels } = await query.graph({
          entity: "inventory_levels",
          fields: ["inventory_item_id", "stocked_quantity"],
        })
        return levels
          .map((level: any) => level.stocked_quantity)
          .sort((a: number, b: number) => b - a)
      }

      expect(await getLevels()).toEqual([1200, 300])

      // Quantities change on 1688
      const base = build1688ProductInfo()
      const restore = mock1688Gateway({
        ...base,
        skuInfos: base.skuInfos!.map((sku, index) => ({
          ...sku,
          amountOnSale: index === 0 ? 77 : 8888,
        })),
        saleInfo: { ...base.saleInfo, amountOnSale: 9000 },
      })
      originalFetch = restore

      const response = await api.post(
        `/admin/1688/stock-sync`,
        {},
        adminHeaders
      )
      expect(response.status).toEqual(200)
      expect(response.data.failed).toEqual(0)
      expect(
        response.data.results.find((r: any) => r.offer_id === OFFER_ID)
          ?.result
      ).toEqual("synced")

      expect(await getLevels()).toEqual([8888, 77])
    })

    it("reports the sync state on the status endpoint", async () => {
      await importOffer()

      const restore = mock1688Gateway()
      originalFetch = restore

      const status = await api.get(`/admin/1688/status`, adminHeaders)
      expect(status.status).toEqual(200)
      expect(status.data.configured).toBe(true)
      expect(status.data.connected).toBe(true)
      expect(status.data.counts.imported).toEqual(1)
      expect(status.data.last_stock_sync_at).toBeFalsy()
    })
  },
})
