import type { Alibaba1688CategoryInfo } from "../../types/alibaba-1688/product"

/**
 * One level of the imported category chain, keyed for Medusa by
 * `external_id = 1688 categoryID`.
 */
export type MappedCategoryLevel = {
  externalId: string
  name: string
}

/**
 * Builds the category chain that gets imported for one 1688 product: the
 * plugin root, the 1688 category chain from the root down to the product's
 * leaf category. The `lookup` resolves a category ID to its 1688 category
 * info (fetched by the caller, cached per run); unknown levels are skipped so
 * an incomplete category cache degrades gracefully.
 */
export function buildCategoryChain(
  categoryId: number | string,
  categoryName: string | undefined,
  lookup: (id: string) => Alibaba1688CategoryInfo | undefined
): MappedCategoryLevel[] {
  const levels: MappedCategoryLevel[] = [
    { externalId: "1688-root", name: "1688" },
  ]

  const chain: MappedCategoryLevel[] = []
  let currentId = String(categoryId)
  const visited = new Set<string>([currentId])
  const leafName = categoryName ?? lookup(currentId)?.name

  while (currentId) {
    const category = lookup(currentId)
    if (!category) {
      break
    }

    chain.unshift({
      externalId: String(category.categoryID),
      name: category.name ?? chain[0]?.name ?? currentId,
    })

    const parentId = category.parentIDs?.length
      ? String(category.parentIDs[category.parentIDs.length - 1])
      : ""

    // "0" is the 1688 root sentinel: the top level has no parent
    if (!parentId || parentId === "0" || visited.has(parentId)) {
      break
    }
    visited.add(parentId)
    currentId = parentId
  }

  // When no category info was cached at all, at least use the leaf name the
  // product itself carries.
  if (!chain.length && leafName) {
    chain.push({ externalId: String(categoryId), name: leafName })
  }

  levels.push(...chain)
  return levels
}
