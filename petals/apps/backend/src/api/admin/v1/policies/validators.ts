import { z } from "@medusajs/framework/zod"

const TYPES = ["shopper_terms", "privacy", "returns", "shipping", "seller_agreement"] as const

export const AdminPoliciesQuery = z
  .object({
    type: z.enum(TYPES).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

// A new version; published versions are never edited.
export const AdminCreatePolicyVersion = z
  .object({
    type: z.enum(TYPES),
    version: z.string().trim().regex(/^\d+(\.\d+){0,2}$/, "Use a version like 1.1 or 2.0."),
    effective_from: z.coerce.date(),
    content: z.string().trim().min(50).max(100_000),
  })
  .strict()

export type AdminPoliciesQueryType = z.infer<typeof AdminPoliciesQuery>
export type AdminCreatePolicyVersionType = z.infer<typeof AdminCreatePolicyVersion>
