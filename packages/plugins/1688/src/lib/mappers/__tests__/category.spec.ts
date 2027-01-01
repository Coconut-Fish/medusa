import { buildCategoryChain } from "../category"
import type { Alibaba1688CategoryInfo } from "../../../types/alibaba-1688/product"

describe("buildCategoryChain", () => {
  const categories: Record<string, Alibaba1688CategoryInfo> = {
    "122952006": {
      categoryID: 122952006,
      name: "连衣裙",
      level: 3,
      parentIDs: [1032198],
    },
    "1032198": {
      categoryID: 1032198,
      name: "女装",
      level: 2,
      parentIDs: [14],
    },
    "14": {
      categoryID: 14,
      name: "服装",
      level: 1,
      parentIDs: [0],
    },
  }
  const lookup = (id: string) => categories[id]

  it("builds the root + 1688 category chain", () => {
    const chain = buildCategoryChain(122952006, "连衣裙", lookup)

    expect(chain).toEqual([
      { externalId: "1688-root", name: "1688" },
      { externalId: "14", name: "服装" },
      { externalId: "1032198", name: "女装" },
      { externalId: "122952006", name: "连衣裙" },
    ])
  })

  it("falls back to the leaf name when nothing is cached", () => {
    const chain = buildCategoryChain(122952006, "连衣裙", () => undefined)

    expect(chain).toEqual([
      { externalId: "1688-root", name: "1688" },
      { externalId: "122952006", name: "连衣裙" },
    ])
  })

  it("stops at unknown parents and avoids loops", () => {
    const chain = buildCategoryChain(
      "1032198",
      undefined,
      (id) => (id === "1032198" ? categories["1032198"] : undefined)
    )

    expect(chain).toEqual([
      { externalId: "1688-root", name: "1688" },
      { externalId: "1032198", name: "女装" },
    ])
  })
})
