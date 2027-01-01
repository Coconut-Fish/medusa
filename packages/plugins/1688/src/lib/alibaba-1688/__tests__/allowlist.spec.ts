import { MedusaError } from "@medusajs/framework/utils"
import {
  ALIBABA_1688_READONLY_APIS,
  assertReadOnlyApiUri,
} from "../allowlist"

/**
 * Every write API of the 1688 "新版商品管理解决方案（商家自用版）" Python SDK
 * (the `aop/api/biz` classes that mutate the store). None of them may ever be
 * sendable.
 */
const SDK_WRITE_API_URIS = [
  "1/com.alibaba.product/alibaba.new.product.add",
  "1/com.alibaba.product/alibaba.new.product.edit",
  "1/com.alibaba.product/alibaba.new.product.getSchema",
  "1/com.alibaba.product/alibaba.new.product.getSubSchema",
  "1/com.alibaba.product/product.increment.editInfo",
  "1/com.alibaba.product/alibaba.product.delete",
  "1/com.alibaba.product/alibaba.product.expire",
  "1/com.alibaba.product/alibaba.product.republish",
  "1/com.alibaba.product/alibaba.product.modifyStock",
  "1/com.alibaba.product/alibaba.product.modifyQuickBackStock",
  "1/com.alibaba.product/alibaba.product.price.update",
  "1/com.alibaba.product/alibaba.product.ptsTag.update",
  "1/com.alibaba.product/alibaba.product.isModifiable",
  "1/com.alibaba.product/alibaba.photobank.photo.add",
  "1/com.alibaba.product/alibaba.photobank.photo.modify",
  "1/com.alibaba.product/alibaba.photobank.photo.delete",
  "1/com.alibaba.product/alibaba.photobank.photo.deleteBatch",
  "1/com.alibaba.product/alibaba.photobank.album.add",
  "1/com.alibaba.product/alibaba.photobank.album.modify",
  "1/com.alibaba.product/alibaba.photobank.album.delete",
  "1/com.alibaba.multimedia/alibaba.video.videocenter.upload",
  "1/com.alibaba.multimedia/alibaba.video.videocenter.modify",
  "1/com.alibaba.multimedia/alibaba.video.videocenter.delete",
  "1/com.alibaba.multimedia/alibaba.video.videocenter.attach",
  "1/com.alibaba.multimedia/alibaba.video.videocenter.detach",
  "1/com.alibaba.product/alibaba.userDefine.category.add",
  "1/cn.alibaba.open/userCategory.offers.add",
  "1/cn.alibaba.open/userCategory.offers.remove",
  "1/cn.alibaba.open/offerGroup.set",
  "1/com.alibaba.product/bussiness.category.update",
  "1/com.alibaba.product/alibaba.product.recommend.saveProductGroup",
  "1/com.alibaba.product/alibaba.product.recommend.editProductGroup",
  "1/com.alibaba.product/alibaba.product.recommend.deleteProductGroup",
  "1/com.alibaba.multimedia/privatedomain.content.publish",
  "1/cn.alibaba.open/trade.order.batch.rate",
]

describe("assertReadOnlyApiUri", () => {
  it("allows exactly the read-only APIs", () => {
    const allowed = Object.values(ALIBABA_1688_READONLY_APIS).map(
      (api) => api.uri
    )

    expect(allowed).toEqual([
      "1/com.alibaba.product/alibaba.product.list.get",
      "1/com.alibaba.product/alibaba.product.get",
      "1/com.alibaba.product/alibaba.product.getByIdList",
      "1/com.alibaba.product/alibaba.category.get",
      "1/system.oauth2/getToken",
      "1/system.oauth2/postponeToken",
    ])

    for (const uri of allowed) {
      expect(() => assertReadOnlyApiUri(uri)).not.toThrow()
    }
  })

  it("rejects every write API of the SDK", () => {
    for (const uri of SDK_WRITE_API_URIS) {
      expect(() => assertReadOnlyApiUri(uri)).toThrow(MedusaError)
      expect(() => assertReadOnlyApiUri(uri)).toThrow(/read-only/)
    }
  })

  it("rejects anything that only looks like an allowed API", () => {
    const impersonations = [
      "1/com.alibaba.product/alibaba.product.delete",
      "1/com.alibaba.product/alibaba.product.get/",
      "1/com.alibaba.product/alibaba.product.getx",
      "1/com.alibaba.product/alibaba.product",
      "2/com.alibaba.product/alibaba.product.get",
      "1/com.alibaba.product/alibaba.new.product.get",
      "1/system.oauth2/setToken",
      "",
      "1/com.alibaba.product/alibaba.product.get?x=1",
    ]

    for (const uri of impersonations) {
      expect(() => assertReadOnlyApiUri(uri)).toThrow(MedusaError)
    }
  })
})
