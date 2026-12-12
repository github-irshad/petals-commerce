import { z } from "@medusajs/framework/zod"

// The values themselves are checked against the product's attribute set in
// setProductAttributesWorkflow; here only the envelope is fixed.
export const AdminSetProductAttributes = z
  .object({
    values: z.record(
      z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
      z.union([z.string().max(500), z.number(), z.boolean(), z.array(z.string().max(100)).max(20)])
    ),
  })
  .strict()

export type AdminSetProductAttributesType = z.infer<typeof AdminSetProductAttributes>

// Product review queue (board #104/#105)
export const AdminListingsQuery = z
  .object({
    status: z.enum(["draft", "pending", "live", "sent_back", "inactive"]).default("pending"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export const AdminListingDecision = z
  .object({
    action: z.enum(["approve", "send_back", "deactivate"]),
    reason: z.string().trim().min(1).max(1000).optional(),
  })
  .strict()
  .refine((b) => b.action !== "send_back" || !!b.reason, { message: "Say why, so the seller can fix it.", path: ["reason"] })

export type AdminListingsQueryType = z.infer<typeof AdminListingsQuery>
export type AdminListingDecisionType = z.infer<typeof AdminListingDecision>
