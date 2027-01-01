/**
 * Types of the 1688 Open Platform "新版商品管理解决方案（商家自用版）" APIs
 * (namespace `com.alibaba.product`, version 1) that this plugin calls. They
 * mirror the documented response models; fields this plugin doesn't use are
 * still declared so real responses can be typed as-is.
 */

export type Alibaba1688PriceRange = {
  startQuantity?: number
  price?: number
}

export type Alibaba1688SkuAttribute = {
  attributeID?: number | string
  attValueID?: number | string
  attributeValue?: string
  customValueName?: string
  skuImageUrl?: string
  attributeDisplayName?: string
  attributeName?: string
  /**
   * `1` for spec attributes, `2` for spec extensions. Only spec attributes
   * become Medusa options.
   */
  attrType?: string
}

export type Alibaba1688SkuInfo = {
  skuId: number | string
  attributes?: Alibaba1688SkuAttribute[]
  cargoNumber?: string
  amountOnSale?: number
  retailPrice?: number
  price?: number
  priceRange?: Alibaba1688PriceRange[]
  skuCode?: string
  specId?: string
  consignPrice?: number
  takeSamplePrice?: number
}

export type Alibaba1688SaleInfo = {
  supportOnlineTrade?: boolean
  priceRanges?: Alibaba1688PriceRange[]
  amountOnSale?: number
  unit?: string
  minOrderQuantity?: number
  batchNumber?: number
  /**
   * `0` fixed price for the offer, `1` price per SKU, `2`/`3` per-SKU price
   * ranges.
   */
  quoteType?: number
  deliveryLimit?: number
  beginAmount?: number
  tax?: string
}

export type Alibaba1688ShippingInfo = {
  unitWeight?: number
  suttleWeight?: number
  offerSuttleWeight?: number
  length?: number
  width?: number
  height?: number
  packageSize?: string
  volume?: number
  handlingTime?: number
  freightTemplateID?: number
}

export type Alibaba1688ImageInfo = {
  /**
   * Image paths relative to `https://cbu01.alicdn.com/`.
   */
  images?: string[]
  isWatermark?: boolean
}

export type Alibaba1688ProductAttribute = {
  attributeID: number | string
  attributeName?: string
  valueID?: number | string
  value?: string
  isCustom?: boolean
}

export type Alibaba1688ProductStatus =
  | "published"
  | "expired"
  | "auto expired"
  | "member expired"
  | "member deleted"
  | "deleted"
  | "modified"
  | "new"
  | "TBD"
  | "approved"
  | "auditing"
  | "untread"

export type Alibaba1688ProductInfo = {
  productID: number | string
  productType?: string
  categoryID: number | string
  categoryName?: string
  attributes?: Alibaba1688ProductAttribute[]
  groupID?: (number | string)[]
  status?: string
  subject?: string
  /**
   * Inline description that may embed image-center URLs.
   */
  description?: string
  language?: string
  image?: Alibaba1688ImageInfo
  skuInfos?: Alibaba1688SkuInfo[]
  saleInfo?: Alibaba1688SaleInfo
  shippingInfo?: Alibaba1688ShippingInfo
  supplierUserId?: string
  mainVedio?: string
  detailVedio?: string
  createTime?: string
  modifyTime?: string
  lastUpdateTime?: string
  expireTime?: string
}

export type Alibaba1688ProductGetResponse = {
  productInfo?: Alibaba1688ProductInfo
  createTime?: string
  lastUpdateTime?: string
  success?: boolean
  message?: string
  code?: string
  errMsg?: string
}

export type Alibaba1688ProductListParams = {
  pageNo: number
  /**
   * The page size. The API currently allows at most 20 per page.
   */
  pageSize: number
  statusList?: string[]
  categoryId?: number | string
  startModifyTime?: string
  endModifyTime?: string
  subjectKey?: string
  cargoNumber?: string
  productIds?: (number | string)[]
  beginStar?: number
  endStar?: number
  groupIds?: string
  startPublishTime?: string
  endPublishTime?: string
  startExpiredTime?: string
  endExpiredTime?: string
  priceStart?: number
  priceEnd?: number
  orderByCondition?:
    | "CREATE_DATE"
    | "POST_DATE"
    | "MODIFY_DATE"
    | "APPROVED_DATE"
    | "EXPIRE_DATE"
    | "STATUS"
    | "ID"
    | "GROUP_ID"
    | "PRICE"
    | "SALE_QUANTITY"
  orderByType?: "ASC" | "DESC"
  supportOnlineTrade?: boolean
  privateOffer?: boolean
  needDetail?: boolean
  needFreight?: boolean
  needUserCategoryInfo?: boolean
}

export type Alibaba1688ProductListResponse = {
  result?: {
    pageResult?: {
      pageIndex?: number
      sizePerPage?: number
      totalRecords?: number
      resultList?: Alibaba1688ProductInfo[]
    }
  }
  success?: boolean
  message?: string
  code?: string
}

export type Alibaba1688ProductGetByIdListResponse = {
  productList?: Alibaba1688ProductInfo[]
  success?: boolean
  message?: string
}

export type Alibaba1688CategoryInfo = {
  categoryID: number | string
  name?: string
  level?: number
  isLeaf?: boolean
  parentIDs?: (number | string)[]
  childIDs?: (number | string)[]
  childCategorys?: Alibaba1688CategoryInfo[]
}

export type Alibaba1688CategoryGetResponse = {
  /**
   * The API documents the field as `succes` (sic); some responses also carry
   * `success`.
   */
  succes?: boolean
  success?: boolean
  categoryInfo?: Alibaba1688CategoryInfo[]
  errorMsg?: string
  errorCode?: string
}

export type Alibaba1688TokenResponse = {
  access_token?: string
  refresh_token?: string
  expire_time?: string | number
  refresh_token_timeout?: string | number
  expires_in?: number
  aliId?: string
  memberId?: string
  resource_owner?: string
  error?: string
  error_message?: string
  error_code?: string
  error_description?: string
  request_id?: string
}
