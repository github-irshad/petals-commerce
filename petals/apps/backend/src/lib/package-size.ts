import { z } from "@medusajs/framework/zod"

/*
 * A variant's packed weight and size (#207), kept in Medusa's own variant
 * fields: `weight` in grams, `length`, `width` and `height` in cm. Delivery
 * charges the higher of the actual and volumetric weight (lib/delivery).
 * Optional when saving; anything missing is flagged to the seller, because
 * delivery then guesses the weight.
 */
export const MAX_WEIGHT_G = 30_000
export const MAX_SIDE_CM = 200

const side = z.number().int("Use whole centimetres.").min(1, "Enter at least 1 cm.").max(MAX_SIDE_CM, `Use centimetres, up to ${MAX_SIDE_CM}.`)

/** Spread into a variant schema, then add `sizeTogether` to it. */
export const PackageFields = {
  weight: z.number().int("Use whole grams.").min(1, "Enter at least 1 g.").max(MAX_WEIGHT_G, `Use grams, up to ${MAX_WEIGHT_G}.`).optional(),
  length: side.optional(),
  width: side.optional(),
  height: side.optional(),
}
export type PackageSize = { weight?: number; length?: number; width?: number; height?: number }

const SIDES = ["length", "width", "height"] as const
export const PACKAGE_KEYS = ["weight", ...SIDES] as const

/** Length, width and height are only useful together. */
export function sizeTogether(v: PackageSize, ctx: z.RefinementCtx) {
  const given = SIDES.filter((s) => v[s] !== undefined)
  if (given.length && given.length < SIDES.length) {
    const missing = SIDES.find((s) => v[s] === undefined)!
    ctx.addIssue({ code: "custom", path: [missing], message: "Give length, width and height together." })
  }
}

/** Only the package fields that were given. */
export const packageOf = (v: PackageSize): PackageSize => Object.fromEntries(PACKAGE_KEYS.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]))

export type SavedPackage = { weight?: number | null; length?: number | null; width?: number | null; height?: number | null }

/** What is saved on the variant, and whether the seller still has something to fill in. */
export function packageView(v: SavedPackage) {
  const n = (x: number | null | undefined) => (typeof x === "number" && x > 0 ? x : null)
  const size = { weight: n(v.weight), length: n(v.length), width: n(v.width), height: n(v.height) }
  return { ...size, package_missing: PACKAGE_KEYS.some((k) => size[k] === null) }
}
