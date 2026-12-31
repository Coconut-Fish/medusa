<p align="center">
  <a href="https://www.medusajs.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://user-images.githubusercontent.com/59018053/229103275-b5e482bb-4601-46e6-8142-244f531cebdb.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://user-images.githubusercontent.com/59018053/229103726-e5b529a3-9b3f-4970-8a1f-c6af37f087bf.svg">
    <img alt="Medusa logo" src="https://user-images.githubusercontent.com/59018053/229103726-e5b529a3-9b3f-4970-8a1f-c6af37f087bf.svg">
    </picture>
  </a>
</p>
<h1 align="center">
  @medusajs/payment-alipay
</h1>

<h4 align="center">
  <a href="https://docs.medusajs.com">Documentation</a> |
  <a href="https://www.medusajs.com">Website</a>
</h4>

<p align="center">
  Building blocks for digital commerce
</p>
<p align="center">
  <a href="https://github.com/medusajs/medusa/blob/develop/LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="Medusa is released under the MIT license." />
  </a>
  <a href="https://github.com/medusajs/medusa/blob/develop/CONTRIBUTING.md">
    <img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg?style=flat" alt="PRs welcome!" />
  </a>
  <a href="https://discord.gg/xpCwq3Kfn8">
    <img src="https://img.shields.io/badge/chat-on%20discord-7289DA.svg" alt="Follow @medusajs on Discord" />
  </a>
  <a href="https://twitter.com/intent/follow?screen_name=medusajs">
    <img src="https://img.shields.io/badge/follow-@medusajs-1DA1F2.svg?style=flat&logo=twitter" alt="Follow @medusajs on Twitter" />
  </a>
</p>

Alipay Payment Module Provider for Medusa: accepts CNY payments through the desktop and mobile cashiers, QR codes, in-app (JSAPI and mini program), and native app payments, confirmed by asynchronous notifications. It ships with `@medusajs/medusa` and is registered through the `@medusajs/medusa/payment-alipay` path.

## At a glance

|                       |                                                  |
| --------------------- | ------------------------------------------------ |
| Package               | `@medusajs/payment-alipay`                       |
| Type                  | Module Provider (Payment Module)                 |
| Provider ID           | `pp_alipay_{id}`, for example `pp_alipay_alipay` |
| Registered by default | No                                               |
| Import from           | `@medusajs/medusa/payment-alipay`                |

## Installation

No installation needed. The provider is a dependency of `@medusajs/medusa`.

## Usage

Register the provider in the Payment Module's `providers` array in `medusa-config.ts`:

```ts
import { defineConfig } from "@medusajs/framework/utils"

module.exports = defineConfig({
  // ...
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

Then enable the provider in a region, for example from the Medusa Admin.

In the Alipay open platform console, set the app's asynchronous notification URL to `{server_url}/hooks/payment/alipay_alipay` (or pass `notifyUrl` accordingly). Generate the RSA2 key pair for the app, keep the application private key as `privateKey`, and copy Alipay's public key as `alipayPublicKey`.

### Payment scenes

The storefront picks the scene per payment session through the session's `data.scene`. Only CNY is supported.

| `scene`  | Alipay API               | How the customer pays                                                                                       |
| -------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `web`    | `alipay.trade.page.pay`  | Redirect to `data.pay_url` (desktop cashier).                                                               |
| `wap`    | `alipay.trade.wap.pay`   | Redirect to `data.pay_url` (mobile cashier).                                                                |
| `qrcode` | `alipay.trade.precreate` | Render the QR code at `data.qr_code`.                                                                       |
| `jsapi`  | `alipay.trade.create`    | Call `my.tradePay({ tradeNO: data.trade_no })` in the mini program or Alipay app. Requires `data.buyer_id`. |
| `app`    | `alipay.trade.app.pay`   | Open the order string in `data.order_str` with the Alipay SDK.                                              |

Optional session data: `subject` (order title), `buyer_id` (`jsapi` only). The provider can restrict the allowed scenes and set a default with the `scenes` and `defaultScene` options.

### Storefront flow

1. Initialize a payment session with the provider, passing `data.scene` (and `buyer_id` for `jsapi`).
2. Send the customer to the payment: redirect to `data.pay_url`, render `data.qr_code`, or invoke the app/mini program payment with `data.trade_no` / `data.order_str`.
3. Complete the cart. The session stays `pending_authorization` until Alipay confirms the payment, so the order is placed right away and marked as awaiting payment.
4. When Alipay sends the notification, the payment is recorded and captured automatically. The storefront can poll the cart or order to reflect the paid state.

Alipay keeps retrying the notification until it receives `success`. The core webhook route always responds `200 "OK"`, so retries happen; they're harmless, as the provider verifies the signature and drops notifications for already-recorded payments.

### Refunds

Use the [Refund Payment Admin API Route](https://docs.medusajs.com/api/admin/payments/refund-payment) as usual. The provider's idempotency key becomes the refund request number, so partial refunds and retries are safe.

## Configuration

| Option            | Type            | Description                                                                     | Default        |
| ----------------- | --------------- | ------------------------------------------------------------------------------- | -------------- |
| `appId`           | `string`        | Required. The app ID of the Alipay open platform application.                   | -              |
| `privateKey`      | `string`        | Required. The application's private key (RSA2), used to sign requests.          | -              |
| `alipayPublicKey` | `string`        | Required. Alipay's public key, used to verify responses and notifications.      | -              |
| `notifyUrl`       | `string`        | Required. The URL Alipay sends asynchronous notifications to.                   | -              |
| `sandbox`         | `boolean`       | Use Alipay's sandbox gateway.                                                   | `false`        |
| `gateway`         | `string`        | Overrides the gateway endpoint.                                                 | production     |
| `returnUrl`       | `string`        | The URL Alipay redirects back to after paying at the `web` and `wap` cashiers.  | -              |
| `quitUrl`         | `string`        | The URL the customer is sent to when quitting the `wap` cashier without paying. | -              |
| `subject`         | `string`        | The fallback order title, unless the session passes `subject`.                  | `"Order"`      |
| `defaultScene`    | `AlipayScene`   | The scene used when the session doesn't pass one.                               | `"web"`        |
| `scenes`          | `AlipayScene[]` | The allowed scenes.                                                             | all scenes     |
| `expireIn`        | `number`        | Minutes an unpaid trade can still be paid (`timeout_express`).                  | Alipay default |

## Resources

- [Payment Module Provider](https://docs.medusajs.com/resources/commerce-modules/payment/payment-provider)
- [Payment Session](https://docs.medusajs.com/resources/commerce-modules/payment/payment-session)
- [Payment Module](https://docs.medusajs.com/resources/commerce-modules/payment)
