import { createHmac } from "node:crypto"

/**
 * Computes the `_aop_signature` of a 1688 Open Platform request, replicating
 * the official Python SDK (`aop/api/base.py`):
 *
 * - every parameter (including system parameters such as `access_token`, but
 *   excluding `_aop_signature` itself) becomes the concatenated `key + value`
 *   string,
 * - the strings are sorted with Python's `sorted()` semantics (Unicode code
 *   point order),
 * - the HMAC-SHA1 of `urlPath + sorted strings`, keyed with the app secret,
 *   hex-encoded and upper-cased, is the signature.
 */
export function signAlibaba1688Request(
  urlPath: string,
  params: Record<string, string>,
  secret: string
): string {
  if (!urlPath) {
    throw new Error("1688 sign error: urlPath missing")
  }
  if (!secret) {
    throw new Error("1688 sign error: secret missing")
  }

  const pairs = Object.entries(params).map(([key, value]) => key + value)
  pairs.sort(compareByCodePoints)

  const message = urlPath + pairs.join("")

  return createHmac("sha1", secret)
    .update(message, "utf8")
    .digest("hex")
    .toUpperCase()
}

/**
 * Sorts like Python's `sorted()`, which compares by Unicode code points.
 * JavaScript's default sort compares UTF-16 code units, which differs from
 * code point order for characters outside the basic multilingual plane.
 */
function compareByCodePoints(a: string, b: string): number {
  const codePointsA = Array.from(a, (char) => char.codePointAt(0)!)
  const codePointsB = Array.from(b, (char) => char.codePointAt(0)!)
  const length = Math.min(codePointsA.length, codePointsB.length)

  for (let i = 0; i < length; i++) {
    if (codePointsA[i] !== codePointsB[i]) {
      return codePointsA[i] - codePointsB[i]
    }
  }

  return codePointsA.length - codePointsB.length
}
