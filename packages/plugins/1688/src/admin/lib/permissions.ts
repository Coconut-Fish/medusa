import type { Permission } from "@medusajs/dashboard/lib"

/**
 * The RBAC permissions used by the plugin's admin UI. The policy resource is
 * declared in `src/types/rbac.ts` for the server; this augmentation makes the
 * `alibaba_1688` resource available to the dashboard's `Permission` type for
 * the admin build.
 */
declare module "@medusajs/types" {
  interface PolicyResourceRegistry {
    alibaba_1688: "alibaba_1688"
  }
}

/**
 * Permissions used by the page's actions, so a button is only enabled when
 * the actor can actually use it.
 */
export const IMPORT_1688_PERMISSIONS: Permission[] = ["alibaba_1688:create"]

export const SYNC_1688_STOCK_PERMISSIONS: Permission[] = ["alibaba_1688:update"]
