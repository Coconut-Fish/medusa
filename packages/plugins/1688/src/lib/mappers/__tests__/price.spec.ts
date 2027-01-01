import { mapPriceRanges, toCents } from "../price"

describe("mapPriceRanges", () => {
  it("maps quantity tiers to prices with min/max quantities", () => {
    const prices = mapPriceRanges(
      [
        { startQuantity: 100, price: 40 },
        { startQuantity: 1, price: 49 },
        { startQuantity: 10, price: 45 },
      ],
      "cny"
    )

    // sorted by startQuantity
    expect(prices).toEqual([
      { currency_code: "cny", amount: 4900, max_quantity: 9 },
      { currency_code: "cny", amount: 4500, min_quantity: 10, max_quantity: 99 },
      { currency_code: "cny", amount: 4000, min_quantity: 100 },
    ])
  })

  it("drops entries without a price", () => {
    const prices = mapPriceRanges(
      [{ startQuantity: 1 }, { startQuantity: 2, price: 5 }],
      "usd"
    )

    expect(prices).toEqual([
      { currency_code: "usd", amount: 500, min_quantity: 2 },
    ])
  })

  it("returns an empty list for undefined ranges", () => {
    expect(mapPriceRanges(undefined, "cny")).toEqual([])
  })

  it("avoids a negative max_quantity for adjacent tiers", () => {
    const prices = mapPriceRanges(
      [
        { startQuantity: 1, price: 10 },
        { startQuantity: 2, price: 9 },
      ],
      "cny"
    )

    expect(prices[0].max_quantity).toBeUndefined()
    expect(prices[1]).toEqual({
      currency_code: "cny",
      amount: 900,
      min_quantity: 2,
    })
  })
})

describe("toCents", () => {
  it("rounds to the smallest currency unit", () => {
    expect(toCents(3.5)).toEqual(350)
    expect(toCents(49.999)).toEqual(5000)
    expect(toCents(0.1 + 0.2)).toEqual(30)
  })
})
