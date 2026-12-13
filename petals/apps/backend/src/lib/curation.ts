import { z } from "@medusajs/framework/zod"

/** Defaults when Mike hasn't curated a product yet. */
export const CURATION_DEFAULTS = {
  is_mikes_pick: false,
  why_picked: null as string | null,
  size_fit_note: null as string | null,
  size_guide: null as SizeGuide | null,
  pairs_with_product_ids: [] as string[],
  returnable: true,
  ships_in_days: 3,
}

/** "Only N left" shows at or below this many. */
export const LOW_STOCK_AT = 3

const cell = z.string().trim().max(40)
export const SizeGuideSchema = z
  .object({
    columns: z.array(cell.min(1)).min(2).max(8),
    rows: z.array(z.array(cell)).min(1).max(20),
  })
  .strict()
  .refine((g) => g.rows.every((r) => r.length === g.columns.length), { message: "Each size guide row needs one value per column." })
export type SizeGuide = z.infer<typeof SizeGuideSchema>

// Fields the admin can change; anything else in the body is refused.
export const SaveCuration = z
  .object({
    is_mikes_pick: z.boolean().optional(),
    why_picked: z.string().trim().max(160).nullable().optional(),
    size_fit_note: z.string().trim().max(300).nullable().optional(),
    size_guide: SizeGuideSchema.nullable().optional(),
    pairs_with_product_ids: z.array(z.string().regex(/^prod_[0-9A-Z]+$/)).max(6).optional(),
    returnable: z.boolean().optional(),
    ships_in_days: z.number().int().min(1).max(15).optional(),
  })
  .strict()
export type SaveCurationType = z.infer<typeof SaveCuration>
export type Curation = typeof CURATION_DEFAULTS
