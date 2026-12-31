import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"

// Alipay takes CNY amounts as a string in major units with exactly two
// decimals, and reports them back in the same format.
const FEN_PER_YUAN = 100

/**
 * Converts a major-unit amount to fen, Alipay's smallest CNY unit.
 * @param amount - The amount in major units.
 * @returns The amount in fen.
 * @throws When the amount has more than two decimals.
 */
export function toFen(amount: BigNumberInput): number {
  const fen = MathBN.mult(MathBN.convert(amount), FEN_PER_YUAN)

  if (!fen.isInteger()) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `CNY amounts cannot have more than two decimals, received: ${fen.toString()} fen`
    )
  }

  return fen.toNumber()
}

/**
 * Converts an amount in fen back to major units.
 * @param fen - The amount in fen.
 * @returns The amount in major units.
 */
export function fromFen(fen: number): number {
  return MathBN.div(fen, FEN_PER_YUAN).toNumber()
}

/**
 * Formats a major-unit amount the way Alipay expects it: a string with exactly
 * two decimals.
 * @param amount - The amount in major units.
 * @returns The formatted amount, e.g. `"12.34"`.
 */
export function formatYuan(amount: BigNumberInput): string {
  return (toFen(amount) / FEN_PER_YUAN).toFixed(2)
}

/**
 * Parses a yuan amount as reported by Alipay into fen.
 * @param yuan - The amount string or number, e.g. `"12.34"`.
 * @returns The amount in fen, or `NaN` when the value isn't a number.
 */
export function parseYuanToFen(yuan: string | number): number {
  const value = typeof yuan === "number" ? yuan : parseFloat(yuan)
  return Math.round(value * FEN_PER_YUAN)
}
