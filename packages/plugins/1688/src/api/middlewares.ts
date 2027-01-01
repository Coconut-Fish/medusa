import { defineMiddlewares } from "@medusajs/framework"
import {
  authorize,
  MiddlewareRoute,
  validateAndTransformBody,
} from "@medusajs/framework/http"
import { PolicyOperation } from "@medusajs/framework/utils"
import { ALIBABA_1688_POLICY_RESOURCE } from "../types/rbac"
import {
  AdminImport1688Products,
  AdminSync1688Stock,
} from "./admin/1688/validators"

const routes: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/admin/1688/status",
    middlewares: [
      authorize([
        {
          resource: ALIBABA_1688_POLICY_RESOURCE,
          operation: PolicyOperation.read,
        },
      ]),
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/1688/products",
    middlewares: [
      authorize([
        {
          resource: ALIBABA_1688_POLICY_RESOURCE,
          operation: PolicyOperation.read,
        },
      ]),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/1688/imports",
    middlewares: [
      authorize([
        {
          resource: ALIBABA_1688_POLICY_RESOURCE,
          operation: PolicyOperation.create,
        },
      ]),
      validateAndTransformBody(AdminImport1688Products),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/1688/stock-sync",
    middlewares: [
      authorize([
        {
          resource: ALIBABA_1688_POLICY_RESOURCE,
          operation: PolicyOperation.update,
        },
      ]),
      validateAndTransformBody(AdminSync1688Stock),
    ],
  },
]

export default defineMiddlewares({ routes })
