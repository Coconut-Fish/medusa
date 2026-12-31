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
  @medusajs/payment-wechat-pay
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

WeChat Pay Payment Module Provider for Medusa: accepts CNY payments through WeChat with Native (QR code), H5, JSAPI (mini program and in-WeChat), and native app payments, confirmed by asynchronous notifications. Built directly on the Merchant API v3 with no third-party runtime dependencies. It ships with `@medusajs/medusa` and is registered through the `@medusajs/medusa/payment-wechat-pay` path.

## At a glance

|                       |                                                          |
| --------------------- | -------------------------------------------------------- |
| Package               | `@medusajs/payment-wechat-pay`                           |
| Type                  | Module Provider (Payment Module)                         |
| Provider ID           | `pp_wechat-pay_{id}`, for example `pp_wechat-pay_wechat` |
| Registered by default | No                                                       |
| Import from           | `@medusajs/medusa/payment-wechat-pay`                    |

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

Then enable the provider in a region, for example from the Medusa Admin.

In the WeChat Pay merchant console:

- Download the API client certificate; `merchantSerialNo` is its serial number and `privateKey` is its private key (`apiclient_key.pem`).
- Copy the 32 character API v3 key as `apiV3Key`.
- Set the payment notification URL to `{server_url}/hooks/payment/wechat-pay_wechat` (or pass `notifyUrl` accordingly).
- Copy the WeChat Pay platform public key and its serial number (`PUB_KEY_ID_...`) as `platformPublicKey` and `platformSerialNo`, used to verify notification signatures.

`privateKey` and `platformPublicKey` accept keys with escaped `\n` sequences or raw base64 without PEM armor.

### Payment scenes

The storefront picks the scene per payment session through the session's `data.scene`. Only CNY is supported.

| `scene`  | API                                | How the customer pays                                              |
| -------- | ---------------------------------- | ------------------------------------------------------------------ |
| `native` | `POST /v3/pay/transactions/native` | Render the QR code at `data.code_url`.                             |
| `h5`     | `POST /v3/pay/transactions/h5`     | Redirect to `data.h5_url`. Requires `data.client_ip`.              |
| `jsapi`  | `POST /v3/pay/transactions/jsapi`  | Call `wx.requestPayment(data.pay_params)`. Requires `data.openid`. |
| `app`    | `POST /v3/pay/transactions/app`    | Invoke the payment from the native app with `data.app_params`.     |

Optional session data: `description` (order description). The provider can restrict the allowed scenes and set a default with the `scenes` and `defaultScene` options.

### Storefront flow

1. Initialize a payment session with the provider, passing `data.scene` (and `openid` / `client_ip` per scene).
2. Send the customer to the payment: render `data.code_url`, redirect to `data.h5_url`, or invoke the in-WeChat / app payment with `data.pay_params` / `data.app_params`.
3. Complete the cart. The session stays `pending_authorization` until WeChat Pay confirms the payment, so the order is placed right away and marked as awaiting payment.
4. When WeChat Pay sends the notification, the payment is recorded and captured automatically. The storefront can poll the cart or order to reflect the paid state.

WeChat Pay retries notifications with increasing intervals until it receives a success response. Retries are harmless, as the provider verifies the signature and drops notifications for already-recorded payments.

### Refunds

Use the [Refund Payment Admin API Route](https://docs.medusajs.com/api/admin/payments/refund-payment) as usual. The provider's idempotency key becomes the refund number, so partial refunds and retries are safe. Note that WeChat refunds can complete asynchronously (`PROCESSING`), while Medusa records the refund when it's requested.

## Configuration

| Option              | Type               | Description                                                                 | Default                         |
| ------------------- | ------------------ | --------------------------------------------------------------------------- | ------------------------------- |
| `appId`             | `string`           | Required. The app ID of the WeChat app the payments are invoked from.       | -                               |
| `mchid`             | `string`           | Required. The merchant ID.                                                  | -                               |
| `merchantSerialNo`  | `string`           | Required. The serial number of the API client certificate.                  | -                               |
| `privateKey`        | `string`           | Required. The API client certificate's private key.                         | -                               |
| `apiV3Key`          | `string`           | Required. The 32 character API v3 key.                                      | -                               |
| `platformPublicKey` | `string`           | Required. The WeChat Pay platform public key, used to verify notifications. | -                               |
| `platformSerialNo`  | `string`           | Required. The serial number of the platform public key.                     | -                               |
| `notifyUrl`         | `string`           | Required. The URL WeChat Pay sends asynchronous notifications to.           | -                               |
| `endpoint`          | `string`           | The gateway endpoint.                                                       | `https://api.mch.weixin.qq.com` |
| `description`       | `string`           | The fallback order description, unless the session passes `description`.    | `"Order"`                       |
| `defaultScene`      | `WechatPayScene`   | The scene used when the session doesn't pass one.                           | `"native"`                      |
| `scenes`            | `WechatPayScene[]` | The allowed scenes.                                                         | all scenes                      |
| `expireIn`          | `number`           | Minutes an unpaid trade can still be paid (`time_expire`).                  | WeChat Pay default              |

## Resources

- [Payment Module Provider](https://docs.medusajs.com/resources/commerce-modules/payment/payment-provider)
- [Payment Session](https://docs.medusajs.com/resources/commerce-modules/payment/payment-session)
- [Payment Module](https://docs.medusajs.com/resources/commerce-modules/payment)
