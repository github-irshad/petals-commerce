import { z } from "@medusajs/framework/zod"
import { NET_QUANTITY_UNITS } from "./declaration"

/** Body for saving a Legal Metrology declaration (#29); every field optional, whitelisted. */
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), "Use plain text: no < or > characters.")
// Only real countries: the product page shows the name (EC-285).
const regions = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" })
const isCountry = (code: string) => /^[A-Z]{2}$/.test(code) && !["ZZ", "EU", "EZ", "UN", "XA", "XB", "QO"].includes(code) && !!regions.of(code)
const party = z.object({ name: text(120), address: text(400) }).strict()

export const SaveDeclaration = z
  .object({
    generic_name: text(120).optional(),
    manufacturer: party.nullable().optional(),
    packer: party.nullable().optional(),
    importer: party.nullable().optional(),
    country_of_origin: z.string().trim().toUpperCase().refine(isCountry, "Use a 2-letter country code, e.g. IN.").optional(),
    net_quantity: z.object({ value: z.number().positive().max(1_000_000), unit: z.enum(NET_QUANTITY_UNITS) }).strict().optional(),
    mrp: z.record(z.string().startsWith("variant_").max(60), z.number().int().min(1).max(1_000_000)).optional(),
    consumer_care: z
      .object({ name: text(120), phone: text(20), email: z.email(), address: text(400) })
      .strict()
      .optional(),
    manufactured_on: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM.").nullable().optional(),
    dimensions: text(200).nullable().optional(),
    // Warranty terms, or "No warranty" (EC-285)
    warranty: text(500).nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to save.")

export type SaveDeclarationType = z.infer<typeof SaveDeclaration>
