# Medusa 1688 Product Import Plugin

Import products from your own 1688 store into Medusa, in bulk, with images, categories, price tiers and stock. The plugin is strictly read-only towards 1688: it can never modify your 1688 listings.

Learn more in the [documentation](https://docs.medusajs.com/learn/fundamentals/plugins.md).

## Install

```bash
npm install @medusajs/1688-plugin
npx medusa db:migrate
```

## Register the plugin

In `medusa-config.ts`:

```ts
module.exports = defineConfig({
  plugins: [
    {
      resolve: "@medusajs/1688-plugin",
      options: {
        appKey: process.env.ALIBABA_1688_APP_KEY,
        appSecret: process.env.ALIBABA_1688_APP_SECRET,
        // Long-lived refresh token from the 1688-authorize script.
        // The ~10h access token is refreshed automatically.
        refreshToken: process.env.ALIBABA_1688_REFRESH_TOKEN,
        // Optional: stock location for imported stock. Defaults to the
        // first stock location.
        stockLocationId: process.env.ALIBABA_1688_STOCK_LOCATION_ID,
      },
    },
  ],
})
```

## Use

1. Authorize once (creates the refresh token):

```bash
npx medusa exec node_modules/@medusajs/1688-plugin/.medusa/server/src/scripts/1688-authorize.js
# open the printed URL, approve, then:
npx medusa exec node_modules/@medusajs/1688-plugin/.medusa/server/src/scripts/1688-authorize.js --code=<code>
```

2. Import offers from the Medusa admin (1688 Products page) or in bulk:

```bash
# every published offer
npx medusa exec node_modules/@medusajs/1688-plugin/.medusa/server/src/scripts/import-1688.js --all
# specific offers
npx medusa exec node_modules/@medusajs/1688-plugin/.medusa/server/src/scripts/import-1688.js --ids=584051070147,123456789
```

Stock syncs from 1688 every 30 minutes (disable with `stockSync: { enabled: false }`).

### What gets imported

- Product title, description (images re-stored in your file service), gallery and thumbnail, weight/dimensions (kg→g), handle `1688-<productID>`, `external_id`
- Spec attributes as product options, one variant per 1688 SKU (SKU ID as variant SKU)
- Quantity-tier prices as Medusa prices with `min_quantity` / `max_quantity`
- The 1688 category chain as Medusa categories
- SKU quantities as inventory levels; offers without SKU specs get one default variant stocked with the offer's total on-sale quantity

Re-imports update changed content only (offers with unchanged content are skipped), add new SKUs, and never touch variants or options you created in Medusa.

### Admin API

| Route | Policy | Description |
| --- | --- | --- |
| `GET /admin/1688/status` | `alibaba_1688:read` | Configuration, connection and import counts |
| `GET /admin/1688/products` | `alibaba_1688:read` | Offers with import state |
| `POST /admin/1688/imports` | `alibaba_1688:create` | Import up to 20 offers by ID |
| `POST /admin/1688/stock-sync` | `alibaba_1688:update` | Sync stock |

Policies are created on `db:migrate` when the RBAC module is installed.
