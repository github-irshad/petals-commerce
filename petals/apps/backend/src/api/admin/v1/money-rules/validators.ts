import { z } from "@medusajs/framework/zod"
import { MoneyRulesSchema } from "../../../../lib/money-rules"

export const AdminMoneyRulesQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

// A new version; published versions are never edited.
export const AdminPublishMoneyRules = z
  .object({
    /** Left out: from now on. */
    effective_from: z.coerce.date().optional(),
    note: z.string().trim().max(300).optional(),
    rules: MoneyRulesSchema,
  })
  .strict()

export type AdminMoneyRulesQueryType = z.infer<typeof AdminMoneyRulesQuery>
export type AdminPublishMoneyRulesType = z.infer<typeof AdminPublishMoneyRules>
