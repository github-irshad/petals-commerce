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
