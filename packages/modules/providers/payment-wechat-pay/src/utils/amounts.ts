import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"

// WeChat Pay takes CNY amounts as an integer number of fen.
const FEN_PER_YUAN = 100

/**
 * Converts a major-unit amount to fen, WeChat Pay's smallest CNY unit.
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
