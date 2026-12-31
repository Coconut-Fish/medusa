import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import { WechatPayProviderService } from "./services"

const services = [WechatPayProviderService]

export default ModuleProvider(Modules.PAYMENT, {
  services,
})
