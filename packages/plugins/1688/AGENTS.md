# @medusajs/1688-plugin

An official Medusa plugin that bulk-imports products from a seller's own 1688 store (the "新版商品管理解决方案（商家自用版）" API group) into Medusa. It is **strictly read-only towards 1688**: its gateway client whitelists the four read APIs it uses and refuses to send anything else, so no write API of the 1688 store can ever be called.

It ships an `alibaba_1688` module (the offer → product tracking table), import and stock-sync workflows, a scheduled stock-sync job, admin API routes, an admin page (`/1688-products`), RBAC policies, and two `medusa exec` scripts.

## Using this package

```bash
npm install @medusajs/1688-plugin
npx medusa db:migrate
```

```ts
module.exports = defineConfig({
  plugins: [
    {
      resolve: "@medusajs/1688-plugin",
      options: {
        appKey: process.env.ALIBABA_1688_APP_KEY,
        appSecret: process.env.ALIBABA_1688_APP_SECRET,
        // long-lived refresh token from the 1688-authorize script; the
        // ~10h access token is refreshed automatically
        refreshToken: process.env.ALIBABA_1688_REFRESH_TOKEN,
        stockLocationId: process.env.ALIBABA_1688_STOCK_LOCATION_ID,
      },
    },
  ],
})
```

| Option | Default | Description |
| --- | --- | --- |
| `appKey` / `appSecret` | required | 1688 Open Platform credentials. |
| `refreshToken` | required for calls | Refresh token obtained with the `1688-authorize` script. There is no option for the access token; it's refreshed automatically. |
| `gatewayUrl` | `https://gw.open.1688.com` | Base URL of the 1688 gateway. Overridable for tests. |
| `currencyCode` | `cny` | Currency imported prices are stored in. |
| `importStatus` | `draft` | Status imported products get on creation. Re-imports never change the status unless an import runs with `sync_status`. |
| `importCategories` | `true` | Import the 1688 category chain (root `1688` → level 1 → 2 → leaf) as Medusa categories, keyed by `external_id`. |
| `importStock` | `true` | Import SKU quantities as inventory levels. Requires `stockLocationId` or at least one stock location (the first one is used). |
| `stockLocationId` | first stock location | The stock location stock is stored in. |
| `maxImages` | `10` | Gallery images imported per product. Description images (20 max) are uploaded as well. |
| `skipUnchanged` | `true` | Skip offers whose imported content didn't change (payload hash on the tracking row). |
| `stockSync.enabled` | `true` | Whether the scheduled job (`*/30 * * * *`) syncs stock. |

Workflow:

1. Authorize once: `npx medusa exec node_modules/@medusajs/1688-plugin/.medusa/server/src/scripts/1688-authorize.js`, approve in the browser, then exchange the code (`--code=<code>`). Set the printed refresh token as `refreshToken`.
2. Import from the admin page (`1688 Products` in the sidebar) or in bulk: `npx medusa exec node_modules/@medusajs/1688-plugin/.medusa/server/src/scripts/import-1688.js --all` (or `--ids=a,b`).
3. Stock syncs every 30 minutes (job `sync-1688-stock`), or on demand from the admin page.

Routes (guarded by the `alibaba_1688` RBAC resource when the RBAC module is installed; `authorize` is a no-op otherwise):

- `GET /admin/1688/status` (`read`) — configuration, connection check, import counts.
- `GET /admin/1688/products` (`read`) — the seller's offers (proxies `alibaba.product.list.get`, max 20 per page) merged with the import state.
- `POST /admin/1688/imports` (`create`) — import up to 20 offers by ID.
- `POST /admin/1688/stock-sync` (`update`) — sync stock of all (or the given) offers.

Imported products: `external_id` and `handle` are the 1688 product ID (`1688-<id>`), SKU IDs become variant SKUs, spec attributes become options, quantity tiers become prices with `min_quantity`/`max_quantity` (in `currencyCode`'s smallest unit), weights convert kg→g, images and description images are downloaded and re-stored in the file service, and `metadata._1688` keeps the offer status, category, image paths and videos. Offers without SKU specs get one default variant, stocked with the offer's total on-sale quantity; stock matching uses `metadata._1688.skuId`, so variants created outside the plugin never receive 1688 quantities. Re-imports update scalars and matched variants in place, add new SKUs, and never touch variants created outside the plugin, options added in Medusa, or SKUs removed from 1688.

Import workflows from `@medusajs/1688-plugin/workflows` (`import1688ProductWorkflow`, `sync1688StockWorkflow`); the drivers `import1688Offers` / `sync1688Stock` live in the package's `lib`.

## Architecture

- `src/lib/alibaba-1688/`: the gateway client. `signature.ts` replicates the official Python SDK's HMAC-SHA1 signing (sorted `key+value` pairs, uppercase hex), `allowlist.ts` declares the only callable APIs and `assertReadOnlyApiUri` throws on anything else, `client.ts` sends form-encoded POSTs with throttling (5 req/s) and retry/backoff, `token.ts` refreshes the access token from the refresh token (~10h validity, refreshed 5 min early; responses carry no new refresh token).
- `src/modules/alibaba-1688/`: the `alibaba_1688` module with the `alibaba_1688_product` table (one row per imported offer: `offer_id` unique, `product_id`, `payload_hash`, import/stock state). The payload hash covers imported content only (subject, description, images, SKUs, prices, category, weights), so status-only changes on 1688 don't trigger re-imports.
- `src/workflows/import/`: `import1688ProductWorkflow` — find product by `external_id` → upload images (reuses the previous upload when the 1688 image paths are unchanged; failed downloads degrade to CDN URLs, with the uploaded files deleted on rollback) → ensure categories → create (`createProductsWorkflow`) or update (`updateProductsWorkflow` scalars + `updateProductVariantsWorkflow`/`createProductVariantsWorkflow` per SKU) → stock levels (`batchInventoryItemLevelsWorkflow`) → upsert tracking row. `src/lib/import-driver.ts` fetches details, builds the category chain (caching `alibaba.category.get` calls), skips unchanged offers and isolates failures per offer.
- `src/workflows/stock-sync/` + `src/lib/stock-sync-driver.ts` + `src/jobs/sync-1688-stock.ts`: iterate the tracking rows (so the 20-per-page list API never needs a full-store traversal), refetch offers by ID in batches of 20 and write quantity changes.
- `src/admin/`: the `1688-products` page (status, search/status filter, per-row and bulk import, stock-sync button) with `PermissionGuard`/`usePermissions`. The translation source is `i18n/json/en.json`; the other locale files start empty and are filled by the daily `admin-i18n-sync.yml` workflow.

## Development

```bash
yarn build:plugin                  # medusa plugin:build -> .medusa/server
yarn test                          # jest over src (unit tests: signature, allowlist, client, token, mappers)
npx medusa plugin:db:generate      # migrations for src/modules/*; never hand-write them
```

- HTTP integration tests live in `integration-tests/http/__tests__/1688/admin/` and use the gateway mock in `integration-tests/helpers/1688.ts` (mocks the four read APIs, the OAuth token endpoint and the image CDN; any other gateway API fails the test). Register the plugin in `integration-tests/http/medusa-config.js` (`gatewayUrl: "http://1688-gateway.test"`). Run `yarn build:plugin` and build `integration-tests/http` (`tsc --allowJs --outDir ./dist`) first.
- Plugin docs: https://docs.medusajs.com/learn/fundamentals/plugins.md

## Gotchas

- Never add a generic request method to `Alibaba1688Client`: the read-only guarantee is structural (whitelisted methods only, `assertReadOnlyApiUri` as a backstop).
- `alibaba.product.list.get` allows at most 20 per page and full traversal only in ID order — bulk scripts paginate with `orderByCondition: "ID"`, stock sync iterates the tracking rows instead.
- The gateway mock in tests must match API names exactly (`alibaba.product.getByIdList` contains `alibaba.product.get` as a substring).
- Step inputs must not drill into the workflow input (`input.config.x`) for primitives: the value resolves to `undefined`. Compute scalars in a `transform` first.
- Don't call generated `MedusaService` methods detached from `this` (e.g. `const f = this.listX; f()`): they lose `this` and fail with `Cannot read properties of undefined (reading 'baseRepository_')`. The service's `listMappings`/`createMapping`/`updateMapping` wrappers also hide the generated generics, whose instantiation is too deep for some call sites.
- Update-path imports must not pass `variants` to `updateProductsWorkflow` — that replaces the whole variant list. Matched variants go through `updateProductVariantsWorkflow`, new SKUs through `createProductVariantsWorkflow`.
- The admin translation source is `src/admin/i18n/json/en.json`; the daily `admin-i18n-sync.yml` workflow fills other locales.
