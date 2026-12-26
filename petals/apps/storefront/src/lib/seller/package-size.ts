/*
 * Packed weight (grams) and size (cm) typed by a seller (#207), checked the
 * same way in the add-product form and the products table. The backend
 * checks everything again.
 */
export const PACKAGE_FIELDS = ["weight", "length", "width", "height"] as const
export type PackageField = (typeof PACKAGE_FIELDS)[number]
export type PackageText = Record<PackageField, string>
export type PackageNumbers = Partial<Record<PackageField, number>>

export const PACKAGE_LABEL: Record<PackageField, string> = { weight: "Weight (g)", length: "Length (cm)", width: "Width (cm)", height: "Height (cm)" }
const MAX: Record<PackageField, number> = { weight: 30_000, length: 200, width: 200, height: 200 }

/** Numbers to save, or one message per wrong field. `required` also asks for the blank ones. */
export function readPackage(text: PackageText, required: boolean): { values: PackageNumbers; errors: Partial<Record<PackageField, string>> } {
  const values: PackageNumbers = {}
  const errors: Partial<Record<PackageField, string>> = {}
  const sizeStarted = (["length", "width", "height"] as const).some((k) => text[k].trim())
  for (const k of PACKAGE_FIELDS) {
    const raw = text[k].trim()
    if (!raw) {
      if (required) errors[k] = k === "weight" ? "Enter the packed weight in grams." : `Enter the packed ${k} in cm.`
      else if (k !== "weight" && sizeStarted) errors[k] = "Give length, width and height together."
      continue
    }
    const n = /^\d+$/.test(raw) ? Number(raw) : NaN
    if (!(n >= 1 && n <= MAX[k])) errors[k] = k === "weight" ? "Use whole grams, up to 30,000." : "Use whole centimetres, up to 200."
    else values[k] = n
  }
  return { values, errors }
}
