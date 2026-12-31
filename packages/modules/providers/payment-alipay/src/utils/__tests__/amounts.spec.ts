import { MedusaError } from "@medusajs/framework/utils"

import { formatYuan, fromFen, parseYuanToFen, toFen } from "../amounts"

describe("Alipay amounts", () => {
  describe("toFen", () => {
    it("converts major units to fen", () => {
      expect(toFen(12.34)).toBe(1234)
      expect(toFen(10)).toBe(1000)
      expect(toFen(0.01)).toBe(1)
      expect(toFen(0)).toBe(0)
    })

    it("accepts string and raw value inputs", () => {
      expect(toFen("12.34")).toBe(1234)
      expect(toFen({ value: "12.34" })).toBe(1234)
    })

    it("throws when the amount has more than two decimals", () => {
      expect(() => toFen(0.001)).toThrow(MedusaError)
      expect(() => toFen(12.345)).toThrow(MedusaError)
    })
  })

  describe("fromFen", () => {
    it("converts fen to major units", () => {
      expect(fromFen(1234)).toBe(12.34)
      expect(fromFen(1000)).toBe(10)
      expect(fromFen(1)).toBe(0.01)
    })
  })

  describe("formatYuan", () => {
    it("formats amounts with exactly two decimals", () => {
      expect(formatYuan(12.34)).toBe("12.34")
      expect(formatYuan(1234.5)).toBe("1234.50")
      expect(formatYuan(10)).toBe("10.00")
      expect(formatYuan(0.01)).toBe("0.01")
    })
  })

  describe("parseYuanToFen", () => {
    it("parses amounts as reported by Alipay", () => {
      expect(parseYuanToFen("12.34")).toBe(1234)
      expect(parseYuanToFen("10.00")).toBe(1000)
      expect(parseYuanToFen("0.01")).toBe(1)
      expect(parseYuanToFen(12.34)).toBe(1234)
    })
  })
})
