export const ALIBABA_1688_MODULE = "alibaba_1688"

export type PluginModule = {
  resolutionPath: string
  key: "alibaba_1688"
  registerModuleService: (service: unknown) => void
}
