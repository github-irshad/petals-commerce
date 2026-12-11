import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"

export const AdminCreateSeller = z
  .object({
    handle: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes."),
    display_name: z.string().trim().min(1).max(120),
    legal_name: z.string().trim().max(200).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    state: z
      .string()
      .trim()
      .regex(/^[A-Z]{2}$/, "Use the 2-letter state code, e.g. KL.")
      .nullable()
      .optional(),
  })
  .strict()

export const AdminCreateSellerUser = z
  .object({
    email: z.email().transform((e) => e.toLowerCase()),
    name: z.string().trim().max(120).nullable().optional(),
    role: z.enum(["owner", "staff"]).optional(),
  })
  .strict()

export const AdminListQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export type AdminCreateSellerType = z.infer<typeof AdminCreateSeller>
export type AdminCreateSellerUserType = z.infer<typeof AdminCreateSellerUser>
export type AdminListQueryType = z.infer<typeof AdminListQuery>

const SellerId = z.string().regex(/^sel_[0-9A-Z]{26}$/)

/** The :id path param must look like a seller id; anything else is a 404. */
export function parseSellerId(id: string): string {
  if (!SellerId.safeParse(id).success) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Seller not found.")
  }
  return id
}
