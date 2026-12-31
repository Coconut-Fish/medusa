# @medusajs/payment-wechat-pay

Payment Module provider for WeChat Pay, built on the Merchant API v3 with no third-party runtime dependencies (`node:crypto` for signatures and encryption). Supports Native (QR), H5, JSAPI (mini program/in-WeChat), and native app payments, with asynchronous payment notifications.

## Using this package

```ts
module.exports = defineConfig({
  modules: [
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/payment-wechat-pay",
            id: "wechat",
            options: {
              appId: process.env.WECHAT_PAY_APP_ID,
              mchid: process.env.WECHAT_PAY_MCHID,
              merchantSerialNo: process.env.WECHAT_PAY_SERIAL_NO,
              privateKey: process.env.WECHAT_PAY_PRIVATE_KEY,
              apiV3Key: process.env.WECHAT_PAY_API_V3_KEY,
              platformPublicKey: process.env.WECHAT_PAY_PLATFORM_PUBLIC_KEY,
              platformSerialNo: process.env.WECHAT_PAY_PLATFORM_SERIAL_NO,
              notifyUrl: `${process.env.MEDUSA_BACKEND_URL}/hooks/payment/wechat-pay_wechat`,
            },
          },
        ],
      },
    },
  ],
})
```

- Options (`WechatPayOptions` in `src/types/index.ts`): `appId`, `mchid`, `merchantSerialNo`, `privateKey`, `apiV3Key` (32 chars), `platformPublicKey`, `platformSerialNo`, and `notifyUrl` (required); `endpoint`, `defaultScene` (default `native`), `scenes`, `expireIn` (minutes), `description` optional.
- Provider ID is `pp_wechat-pay_{id}`. Register one instance per merchant/app pair.
- Notifications: set the merchant console's notification URL to `{server_url}/hooks/payment/wechat-pay_{id}`.
- The storefront picks the scene per session with `data.scene` (`native`, `h5`, `jsapi`, `app`), plus `description` and, per scene, `openid` (`jsapi`) or `client_ip` (`h5`). Only `cny` is supported.
- Docs: https://docs.medusajs.com/resources/commerce-modules/payment/payment-session.md
- Build a custom payment provider: https://docs.medusajs.com/resources/references/payment/provider.md

## Architecture

- `src/services/wechat-pay-provider.ts`: `WechatPayProviderService` (identifier `wechat-pay`) with all logic.
  - `initiatePayment` creates the trade (`POST /v3/pay/transactions/{scene}`) and stores the payment details (`code_url`, `h5_url`, signed `pay_params`/`app_params`) in the session's `data`.
  - `authorizePayment` and `getPaymentStatus` query the trade and map `SUCCESS`/`REFUND` to `captured`, `CLOSED`/`REVOKED`/`PAYERROR` to `error`, and everything else to `pending_authorization`.
  - `getWebhookActionAndData` verifies the notification signature (`Wechatpay-*` headers, serial number, five-minute timestamp window), decrypts the AES-256-GCM resource with the API v3 key, and returns `captured` for `TRANSACTION.SUCCESS`, dropping notifications for sessions that were already recorded.
  - Refunds use `POST /v3/refund/domestic/refunds` with Medusa's idempotency key as `out_refund_no`.
- `src/utils/signature.ts`: request signing (`WECHATPAY2-SHA256-RSA2048`), notification verification, resource decryption, client payment parameter signing, PEM normalization.
- `src/utils/client.ts`: fetch-based HTTP client that signs requests and maps gateway errors to `MedusaError`s.
- `src/utils/trade-no.ts`: the trade number is the session's ULID plus a two-digit attempt counter (WeChat's `out_trade_no` limit is 32 chars; a Medusa session id is 33).
- `src/utils/amounts.ts`, `src/utils/time.ts`: fen conversion and RFC 3339 `time_expire` formatting with the server's UTC offset.

## Development

- `yarn build`, `yarn test` (unit tests in `src/services/__tests__` and `src/utils/__tests__`, with the HTTP client mocked and test RSA keys generated per run).

## Gotchas

- The deferred-authorization flow is used for every scene: `authorizePayment` returns `pending_authorization` for unpaid trades, so the cart completes and the order is placed before the customer pays. The notification (or a later authorization) creates the payment.
- WeChat Pay retries notifications with increasing intervals. Retries are harmless: the provider verifies the signature and drops notifications for already-recorded payments. Concurrent duplicates can still slip through the gap.
- Session `data` keys (`out_trade_no`, `attempt`, `scene`, `amount`, `amount_fen`, `description`, `openid`, `client_ip`) are provider-owned and written explicitly on initiation; storefront input can't forge them.
- The trade number changes (attempt counter increments) whenever the session amount changes on an unpaid trade, as WeChat doesn't allow reusing a closed trade number with a new amount.
- `platformPublicKey`/`platformSerialNo` are the WeChat Pay platform public key pair from the merchant console (or a downloaded platform certificate's public key). Notifications signed with another serial are rejected; when WeChat Pay rotates the key, both options must be updated.
- WeChat refunds can be asynchronous: the API may answer `PROCESSING` while the money is still moving, but Medusa records the refund when it's requested. A later `REFUND.SUCCESS` notification is dropped.
- The webhook capture amount uses the transaction's `payer_total` (what the customer paid after deductions), falling back to `total`. If the two differ, Medusa records a partial capture.
- Medusa doesn't pass the capture amount to providers, and WeChat has no capture step anyway: `capturePayment` only confirms the trade was paid.
- `privateKey` and `platformPublicKey` accept escaped `\n` sequences or raw base64 without PEM armor; they're normalized at construction.
- `deletePayment` returns the data untouched when it holds no `out_trade_no`: the payment module deletes the session with the raw initiation data when persisting it fails, which doesn't hold the trade number yet, so no trade is closed.
