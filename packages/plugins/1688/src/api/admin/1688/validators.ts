import { z } from "@medusajs/framework/zod"

export const AdminImport1688Products = z
  .object({
    /**
     * The 1688 offer IDs to import. At most 20 per request, mirroring the
     * list API's page size.
     */
    product_ids: z.array(z.string()).min(1).max(20),
    skip_unchanged: z.boolean().optional(),
    sync_status: z.boolean().optional(),
  })
  .strict()

export type AdminImport1688ProductsType = z.infer<typeof AdminImport1688Products>

export const AdminSync1688Stock = z
  .object({
    /**
     * Restricts the sync to these offer IDs. Defaults to every tracked offer.
     */
    product_ids: z.array(z.string()).max(200).optional(),
  })
  .strict()

export type AdminSync1688StockType = z.infer<typeof AdminSync1688Stock>
