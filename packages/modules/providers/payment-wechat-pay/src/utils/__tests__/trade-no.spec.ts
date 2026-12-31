import { MedusaError } from "@medusajs/framework/utils"

import { newTradeNo, nextTradeNo, sessionIdFromTradeNo } from "../trade-no"

// The canonical 26 character ULID from the ulid specification.
const ULID = "01ARZ3NDEKTSV4RRFFQ69G5FAV"

describe("WeChat Pay trade numbers", () => {
  describe("newTradeNo", () => {
    it("creates a number within WeChat Pay's 32 character limit", () => {
      const tradeNo = newTradeNo(`payses_${ULID}`)

      expect(tradeNo).toHaveLength(28)
      expect(tradeNo.slice(26)).toBe("00")
    })

    it("derives the number from the payment session id", () => {
      const tradeNo = newTradeNo(`payses_${ULID}`)

      expect(tradeNo).toBe(`${ULID}00`)
      expect(sessionIdFromTradeNo(tradeNo)).toBe(`payses_${ULID}`)
    })

    it("throws when the payment session id doesn't follow the expected format", () => {
      expect(() => newTradeNo(ULID)).toThrow(MedusaError)
      expect(() => newTradeNo("payses_short")).toThrow(MedusaError)
    })
  })

  describe("nextTradeNo", () => {
    it("increments the attempt counter", () => {
      const tradeNo = `${ULID}00`

      expect(nextTradeNo(tradeNo)).toBe(`${ULID}01`)
      expect(nextTradeNo(`${ULID}09`)).toBe(`${ULID}10`)
    })

    it("throws when the maximum number of attempts is reached", () => {
      expect(() => nextTradeNo(`${ULID}99`)).toThrow(MedusaError)
    })
  })

  describe("sessionIdFromTradeNo", () => {
    it("reconstructs the payment session id from a trade number", () => {
      const tradeNo = `${ULID}05`

      expect(sessionIdFromTradeNo(tradeNo)).toBe(`payses_${ULID}`)
    })
  })
})
