import { z } from "@medusajs/framework/zod"

/** "Fab India Pvt." → "fab-india-pvt" */
export const brandHandle = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

// Letters (any script), digits, spaces and & ' . - only; set to null to remove.
export const SetProductBrand = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[\p{L}\p{N}][\p{L}\p{N} &'.\-]*$/u, "Use letters, numbers, spaces and & ' . - only.")
      .refine((n) => brandHandle(n).length > 0, "Enter the brand name.")
      .nullable(),
  })
  .strict()
export type SetProductBrandType = z.infer<typeof SetProductBrand>

export const StoreBrandsQuery = z.object({ category_id: z.string().startsWith("pcat_").max(60).optional() }).strict()
export type StoreBrandsQueryType = z.infer<typeof StoreBrandsQuery>
