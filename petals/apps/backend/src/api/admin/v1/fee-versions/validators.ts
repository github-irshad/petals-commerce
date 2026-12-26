import { z } from "@medusajs/framework/zod"
import { FeeRulesSchema } from "../../../../lib/fees"

export const AdminFeeVersionsQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

// A new version; published versions are never edited.
export const AdminCreateFeeVersion = z
  .object({
    /** Left out: from now on. */
    effective_from: z.coerce.date().optional(),
    note: z.string().trim().max(300).optional(),
    rules: FeeRulesSchema,
  })
  .strict()

export type AdminFeeVersionsQueryType = z.infer<typeof AdminFeeVersionsQuery>
export type AdminCreateFeeVersionType = z.infer<typeof AdminCreateFeeVersion>
