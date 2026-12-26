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
    // Name or handle contains (case-insensitive), for pickers (#192)
    q: z.string().trim().max(80).optional(),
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

// Verification queue (board #102)
export const AdminVerificationQueueQuery = z
  .object({
    status: z.enum(["submitted", "in_review", "needs_changes"]).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

const note = z.string().trim().min(1).max(1000)

export const AdminRecordSellerCheck = z
  .object({
    type: z.enum(["identity_call", "email", "gstin", "pan", "bank_account", "document"]),
    // Required for documents (which document); ignored otherwise
    subject_id: z.string().startsWith("sdoc_").max(60).optional(),
    status: z.enum(["verified", "rejected"]),
    notes: note.optional(),
  })
  .strict()
  .refine((b) => b.status !== "rejected" || !!b.notes, { message: "Say what's wrong so the seller can fix it.", path: ["notes"] })
  .refine((b) => b.type !== "document" || !!b.subject_id, { message: "Choose which document.", path: ["subject_id"] })

export const AdminSellerDecision = z
  .object({ action: z.enum(["approve", "request_changes", "reject"]), note: note.optional() })
  .strict()
  .refine((b) => b.action !== "request_changes" || !!b.note, { message: "Tell the seller what to change.", path: ["note"] })
  .refine((b) => b.action !== "reject" || !!b.note, { message: "Give a reason. The seller sees it.", path: ["note"] })

export type AdminVerificationQueueQueryType = z.infer<typeof AdminVerificationQueueQuery>
export type AdminRecordSellerCheckType = z.infer<typeof AdminRecordSellerCheck>
export type AdminSellerDecisionType = z.infer<typeof AdminSellerDecision>

// Move a product to another seller (board #192)
export const AdminSetProductSeller = z.object({ seller_id: z.string().startsWith("sel_").max(60) }).strict()
export type AdminSetProductSellerType = z.infer<typeof AdminSetProductSeller>
