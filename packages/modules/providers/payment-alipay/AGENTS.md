# @medusajs/payment-alipay

Payment Module provider for Alipay, built on Alipay OpenAPI v2 through the official `alipay-sdk`. Supports the desktop and mobile cashiers, QR codes, in-app (JSAPI/mini program), and native app payments, with asynchronous payment notifications.

## Using this package

```ts
module.exports = defineConfig({
  modules: [
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/payment-alipay",
            id: "alipay",
            options: {
              appId: process.env.ALIPAY_APP_ID,
              privateKey: process.env.ALIPAY_PRIVATE_KEY,
              alipayPublicKey: process.env.ALIPAY_PUBLIC_KEY,
              notifyUrl: `${process.env.MEDUSA_BACKEND_URL}/hooks/payment/alipay_alipay`,
            },
          },
        ],
      },
    },
  ],
})
```

- Options (`AlipayOptions` in `src/types/index.ts`): `appId`, `privateKey`, `alipayPublicKey`, and `notifyUrl` (required); `sandbox`, `gateway`, `returnUrl`, `quitUrl`, `subject`, `defaultScene` (default `web`), `scenes`, `expireIn` (minutes) optional.
- Provider ID is `pp_alipay_{id}`. Register one instance per Alipay app.
- Notifications: point the Alipay app at `{server_url}/hooks/payment/alipay_{id}`.
- The storefront picks the scene per session with `data.scene` (`web`, `wap`, `qrcode`, `jsapi`, `app`), plus `subject` and, for `jsapi`, `buyer_id`. Only `cny` is supported.
- Docs: https://docs.medusajs.com/resources/commerce-modules/payment/payment-session.md
- Build a custom payment provider: https://docs.medusajs.com/resources/references/payment/provider.md

## Architecture

- `src/services/alipay-provider.ts`: `AlipayProviderService` (identifier `alipay`) with all logic.
  - `initiatePayment` creates the trade with the scene's API (`alipay.trade.page.pay` / `wap.pay` via `pageExecute`, `precreate`, `create`, `app.pay` via `sdkExecute`) and stores the payment details (`pay_url`, `qr_code`, `trade_no`, `order_str`) in the session's `data`.
  - `authorizePayment` and `getPaymentStatus` query `alipay.trade.query` and map `TRADE_SUCCESS`/`TRADE_FINISHED` to `captured`, `TRADE_CLOSED` to `error`, and everything else to `pending_authorization`. A missing trade is still pending.
  - `getWebhookActionAndData` verifies the notification's signature against `rawData` (`checkNotifySignV2`, as the parameters are already decoded), then returns `captured` for successful trades and drops notifications for sessions that were already recorded.
  - Refunds use `alipay.trade.refund` with Medusa's idempotency key as `out_request_no`, so partial refunds and retries are idempotent.
- `src/utils/trade-no.ts`: the trade number is the session's ULID plus a two-digit attempt counter; the session id is reconstructed from it to map notifications back.
- `src/utils/amounts.ts`: converts Medusa's major units to/from fen (Alipay's CNY unit) and formats the two-decimal yuan strings Alipay expects.

## Development

- `yarn build`, `yarn test` (unit tests in `src/services/__tests__` and `src/utils/__tests__`, with the SDK client mocked).

## Gotchas

- The deferred-authorization flow is used for every scene: `authorizePayment` returns `pending_authorization` for unpaid trades, so the cart completes and the order is placed before the customer pays. The notification (or a later authorization) creates the payment.
- The core webhook route always responds `200 "OK"`, not the literal `success` Alipay expects, so Alipay retries for a while. Retries are harmless: the provider verifies the signature and drops notifications for already-recorded payments. Concurrent duplicates can still slip through the gap.
- Session `data` keys (`out_trade_no`, `attempt`, `scene`, `amount`, `amount_fen`, `subject`, `buyer_id`) are provider-owned and written explicitly on initiation; storefront input can't forge them.
- The trade number changes (attempt counter increments) whenever the session amount changes on an unpaid trade, as Alipay doesn't allow reusing a closed trade number with a new amount.
- Medusa doesn't pass the capture amount to providers, and Alipay has no capture step anyway: `capturePayment` only confirms the trade was paid.
- Alipay's refund response confirms the refund synchronously (`fund_change`), which is stored under `data.last_refund`.
- The SDK client is created with `camelcase: false`, so response keys keep the API reference's snake_case (`trade_no`, `sub_code`, ...).
- `sandbox` switches the gateway to `https://openapi.alipaydev.com/gateway.do`; pass `gateway` to override it entirely.
- Notification parameters are decoded once from the urlencoded body and verified as-is with `checkNotifySignV2`. Don't switch to `checkNotifySign`: it decodes the values again and throws a `URIError` on a `%`, e.g. a subject like `50% off`.
- `deletePayment` returns the data untouched when it holds no `out_trade_no`: the payment module deletes the session with the raw initiation data when persisting it fails, which doesn't hold the trade number yet, so no trade is closed.
