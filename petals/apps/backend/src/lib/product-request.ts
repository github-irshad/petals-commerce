import { z } from "@medusajs/framework/zod"

/** Request a product (board #95). Plain text only; the email is optional. */
const plain = (min: number, max: number) =>
  z.string().trim().min(min).max(max).refine((v) => !/[<>]/.test(v), "Use plain text: no < or > characters.")

export const CreateProductRequest = z
  .object({
    query: plain(2, 120),
    details: plain(1, 500).optional(),
    email: z.email().max(254).optional(),
  })
  .strict()
export type CreateProductRequestType = z.infer<typeof CreateProductRequest>

export const ListProductRequests = z
  .object({
    status: z.enum(["new", "reviewed", "added", "declined"]).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export const UpdateProductRequest = z
  .object({
    status: z.enum(["new", "reviewed", "added", "declined"]).optional(),
    admin_note: plain(1, 500).nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change.")
export type UpdateProductRequestType = z.infer<typeof UpdateProductRequest>
