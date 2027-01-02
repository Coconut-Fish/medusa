import { Module } from "@medusajs/framework/utils"
import { ALIBABA_1688_MODULE } from "../../types"
import Alibaba1688ModuleService from "./service"

export default Module(ALIBABA_1688_MODULE, {
  service: Alibaba1688ModuleService,
})
