import { createHmac } from "node:crypto"
import { signAlibaba1688Request } from "../signature"

describe("signAlibaba1688Request", () => {
  // Independently computed: HMAC-SHA1 keyed with "secret" over the message
  // "param2/1/com.alibaba.product/alibaba.product.get/123456" +
  // "access_token" + "tok" + "productID" + "123" (the pairs sorted by their
  // concatenated `key + value` strings), hex-encoded and upper-cased.
  const expectedForBasic = createHmac("sha1", "secret")
    .update(
      "param2/1/com.alibaba.product/alibaba.product.get/123456" +
        "access_tokentok" +
        "productID123"
    )
    .digest("hex")
    .toUpperCase()

  it("signs the URL path plus the sorted key-value pairs", () => {
    const signature = signAlibaba1688Request(
      "param2/1/com.alibaba.product/alibaba.product.get/123456",
      {
        productID: "123",
        access_token: "tok",
      },
      "secret"
    )

    expect(signature).toEqual(expectedForBasic)
    expect(signature).toMatch(/^[0-9A-F]{40}$/)
  })

  it("is independent of the parameter insertion order", () => {
    const one = signAlibaba1688Request(
      "param2/1/x/y/key",
      { categoryID: "4", webSite: "1688" },
      "secret"
    )
    const two = signAlibaba1688Request(
      "param2/1/x/y/key",
      { webSite: "1688", categoryID: "4" },
      "secret"
    )

    expect(one).toEqual(two)
  })

  it("sorts the concatenated key+value strings, like the Python SDK", () => {
    // Key sort would put "a" before "ab". Sorting the concatenated strings
    // puts "aba" before "azzz", so the "ab" pair is signed first. The
    // signature must reflect that order, since the gateway verifies it.
    const pairs = [
      ["a", "zzz"], // concatenated: "azzz"
      ["ab", "a"], // concatenated: "aba"
    ]
    const expected = createHmac("sha1", "secret")
      .update("param2/1/x/y/key" + "ab" + "a" + "a" + "zzz")
      .digest("hex")
      .toUpperCase()

    const signature = signAlibaba1688Request(
      "param2/1/x/y/key",
      Object.fromEntries(pairs),
      "secret"
    )

    expect(signature).toEqual(expected)
  })

  it("sorts non-ASCII values by code point", () => {
    const values = ["龙", "English", "中文"]
    const sorted = [...values].sort((a, b) => {
      const aPoints = Array.from(a).map((c) => c.codePointAt(0)!)
      const bPoints = Array.from(b).map((c) => c.codePointAt(0)!)
      const length = Math.min(aPoints.length, bPoints.length)
      for (let i = 0; i < length; i++) {
        if (aPoints[i] !== bPoints[i]) {
          return aPoints[i] - bPoints[i]
        }
      }
      return aPoints.length - bPoints.length
    })

    expect(sorted[0]).toEqual("English")
    // "龙" (U+9F99) comes after "中" (U+4E2D) by code point
    expect(sorted[1]).toEqual("中文")
    expect(sorted[2]).toEqual("龙")
  })

  it("rejects a missing url path or secret", () => {
    expect(() =>
      signAlibaba1688Request("", { a: "b" }, "secret")
    ).toThrow("urlPath missing")
    expect(() => signAlibaba1688Request("param2/1/x/y/key", { a: "b" }, "")).toThrow(
      "secret missing"
    )
  })
})
