import type { Alibaba1688ProductInfo } from "../../../types/alibaba-1688/product"

/**
 * A realistic `productInfo` as returned by `alibaba.product.get`, with two
 * spec attributes (颜色/尺码), four SKUs, quantity-tier prices and the usual
 * shipping fields.
 */
export const sampleProductInfo: Alibaba1688ProductInfo = {
  productID: 584051070147,
  productType: "wholesale",
  categoryID: 122952006,
  categoryName: "连衣裙",
  status: "published",
  subject: "2026春季新款女装碎花连衣裙",
  description:
    '<p>特价促销</p><script>alert("x")</script><img src="https://cbu01.alicdn.com/img/ibank/2014/766/624/1652426667_642119312.jpg" /><img src="https://cbu01.alicdn.com/img/ibank/detail_1.jpg" />',
  language: "zh_CN",
  image: {
    images: [
      "img/ibank/2014/766/624/1652426667_642119312.jpg",
      "img/ibank/2014/766/624/1652426668_642119313.jpg",
    ],
    isWatermark: false,
  },
  attributes: [
    { attributeID: 1, attributeName: "风格", value: "通勤", isCustom: false },
  ],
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
      cargoNumber: "SKU-A1",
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
    freightTemplateID: 1,
  },
  mainVedio: "https://cbu01.alicdn.com/video/main.mp4",
}

/**
 * A product without SKU specs, priced with offer-level quantity tiers.
 */
export const sampleNoSkuProductInfo: Alibaba1688ProductInfo = {
  productID: 123456789,
  categoryID: 26,
  categoryName: "袜子",
  status: "published",
  subject: "纯棉袜子",
  description: "<p>好袜子</p>",
  image: { images: ["img/ibank/socks.jpg"] },
  saleInfo: {
    quoteType: 0,
    priceRanges: [{ startQuantity: 1, price: 3.5 }],
    amountOnSale: 10000,
    unit: "双",
  },
}
