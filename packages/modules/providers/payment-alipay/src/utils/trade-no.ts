import { MedusaError } from "@medusajs/framework/utils"

// Medusa payment session ids have the shape `payses_<ulid>` with a 26
// character ULID (see `packages/modules/payment/src/models/payment-session.ts`).
// Alipay allows up to 64 characters for the merchant trade number, but WeChat
// Pay only allows 32, so both providers share the same scheme: the trade
// number is the session's ULID plus a two-digit attempt counter. The counter
// increments whenever a trade has to be recreated with a new amount, as a
// closed trade number can't be reused with a different amount. Deriving the
// trade number from the session id is what maps an async notification back to
// its session.
const SESSION_ID_PREFIX = "payses_"
const ULID_LENGTH = 26
const MAX_ATTEMPT = 99

/**
 * Creates the trade number for a new payment session.
 * @param sessionId - The Medusa payment session id, e.g. `payses_01ARZ3NDEKTSV4RRFFQ69G5FAV`.
 * @returns The trade number, e.g. `01ARZ3NDEKTSV4RRFFQ69G5FAV00`.
 * @throws When the payment session id doesn't follow the expected format.
 */
export function newTradeNo(sessionId: string): string {
  const sessionUlid = sessionId.slice(SESSION_ID_PREFIX.length)

  if (
    !sessionId.startsWith(SESSION_ID_PREFIX) ||
    sessionUlid.length !== ULID_LENGTH
  ) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Cannot derive the trade number from the payment session id ${sessionId}`
    )
  }

  return `${sessionUlid}00`
}

/**
 * Creates the trade number for the next attempt of an existing payment
 * session.
 * @param tradeNo - The current trade number.
 * @returns The trade number with an incremented attempt counter.
 * @throws When the session already reached the maximum number of attempts.
 */
export function nextTradeNo(tradeNo: string): string {
  const attempt = parseInt(tradeNo.slice(ULID_LENGTH), 10) + 1

  if (Number.isNaN(attempt)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `The trade number ${tradeNo} doesn't follow the expected format`
    )
  }

  if (attempt > MAX_ATTEMPT) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Cannot create more than ${MAX_ATTEMPT} trades for the same payment session`
    )
  }

  return `${tradeNo.slice(0, ULID_LENGTH)}${String(attempt).padStart(2, "0")}`
}

/**
 * Reconstructs the Medusa payment session id from a trade number, to map an
 * async notification back to its session.
 * @param tradeNo - The trade number from the gateway.
 * @returns The payment session id, e.g. `payses_01ARZ3NDEKTSV4RRFFQ69G5FAV`.
 */
export function sessionIdFromTradeNo(tradeNo: string): string {
  return `${SESSION_ID_PREFIX}${tradeNo.slice(0, ULID_LENGTH)}`
}
