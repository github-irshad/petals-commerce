import { z } from "@medusajs/framework/zod"

const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the month as YYYY-MM.")

export const AddBatch = z
  .object({
    batch_number: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9\-/.]{0,39}$/, "Use the batch number as printed: letters, numbers, - / ."),
    made_on: MONTH.refine((m) => m <= new Date().toISOString().slice(0, 7), "The made date can't be in the future."),
    best_before: MONTH,
    quantity: z.number().int().min(0).max(100_000),
  })
  .strict()
export type AddBatchType = z.infer<typeof AddBatch>

export const UpdateBatch = z
  .object({ quantity: z.number().int().min(0).max(100_000).optional(), recall: z.literal(true).optional() })
  .strict()
  .refine((b) => b.quantity !== undefined || b.recall, "Nothing to change.")
export type UpdateBatchType = z.infer<typeof UpdateBatch>
