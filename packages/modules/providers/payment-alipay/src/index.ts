import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import { AlipayProviderService } from "./services"

const services = [AlipayProviderService]

export default ModuleProvider(Modules.PAYMENT, {
  services,
})
