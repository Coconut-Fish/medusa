import {
  mapOptions,
  mapStockQuantities,
  DEFAULT_VARIANT_OPTION,
} from "../product-attributes"
import { sampleProductInfo, sampleNoSkuProductInfo } from "../__fixtures__/sample-products"

describe("mapOptions", () => {
  it("aggregates spec attributes into options with unique values", () => {
    const options = mapOptions(sampleProductInfo.skuInfos!)

    expect(options).toEqual([
      { title: "颜色", values: ["红色"] },
      { title: "尺码", values: ["S", "M"] },
    ])
  })

  it("returns the default option when no SKU specs exist", () => {
    expect(mapOptions([])).toEqual([
      { title: DEFAULT_VARIANT_OPTION.title, values: [DEFAULT_VARIANT_OPTION.value] },
    ])
  })

  it("ignores non-spec attributes", () => {
    const options = mapOptions([
      {
        skuId: 1,
        attributes: [
          { attributeID: 1, attributeName: "面料", attributeValue: "棉", attrType: "2" },
          { attributeID: 2, attributeName: "颜色", attributeValue: "蓝", attrType: "1" },
        ],
      },
    ])

    expect(options).toEqual([{ title: "颜色", values: ["蓝"] }])
  })
})

describe("mapStockQuantities", () => {
  it("collects per-SKU and default quantities", () => {
    const quantities = mapStockQuantities(sampleProductInfo)

    expect(quantities.bySkuId).toEqual({
      "4469920756190": 1200,
      "4469920756191": 300,
    })
    expect(quantities.defaultQuantity).toEqual(1500)
  })

  it("works for products without SKUs", () => {
    const quantities = mapStockQuantities(sampleNoSkuProductInfo)

    expect(quantities.bySkuId).toEqual({})
    expect(quantities.defaultQuantity).toEqual(10000)
  })
})
