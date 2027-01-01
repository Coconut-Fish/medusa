---
"@medusajs/1688-plugin": patch
---

feat(1688): add 1688 product import plugin

New official plugin that bulk-imports products from a seller's own 1688 store into Medusa. Strictly read-only towards 1688: the gateway client whitelists only the read APIs (product.list.get, product.get, product.getByIdList, category.get) and refuses to send anything else.

Ships an `alibaba_1688` module (offer → product tracking), import and stock-sync workflows, a 30-minute stock-sync job, admin API routes with RBAC policies (`alibaba_1688` resource), an admin page (`1688 Products`), and `medusa exec` scripts for one-time authorization and bulk imports. Imports images (downloaded into the file service), categories, SKU variants with quantity-tier prices, and initial stock; re-imports are idempotent and skip unchanged offers.
