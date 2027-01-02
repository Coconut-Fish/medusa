import type {
  Alibaba1688PluginOptions,
  Alibaba1688ResolvedConfig,
} from "../types"

/**
 * The plugin options with defaults applied, as used by the workflows.
 */
export function resolveConfig(
  options: Alibaba1688PluginOptions,
  overrides: Partial<Alibaba1688ResolvedConfig> = {}
): Alibaba1688ResolvedConfig {
  return {
    currencyCode: overrides.currencyCode ?? options.currencyCode ?? "cny",
    importStatus:
      overrides.importStatus ??
      options.importStatus ??
      ("draft" as Alibaba1688ResolvedConfig["importStatus"]),
    importCategories:
      overrides.importCategories ?? options.importCategories ?? true,
    importStock: overrides.importStock ?? options.importStock ?? true,
    stockLocationId:
      overrides.stockLocationId ?? options.stockLocationId ?? undefined,
    maxImages: overrides.maxImages ?? options.maxImages ?? 10,
    skipUnchanged: overrides.skipUnchanged ?? options.skipUnchanged ?? true,
    syncStatus: overrides.syncStatus ?? false,
  }
}
