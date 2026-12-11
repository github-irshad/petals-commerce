import { z } from "@medusajs/framework/zod"

// Every list is paginated: 20 by default, 50 at most.
export const SellerListQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export type SellerListQueryType = z.infer<typeof SellerListQuery>
