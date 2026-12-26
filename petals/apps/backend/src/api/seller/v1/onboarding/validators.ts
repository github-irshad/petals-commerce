import { z } from "@medusajs/framework/zod"
import {
  BANK_ACCOUNT,
  panFromGstin,
  stateFromGstin,
  zGstin,
  zIfsc,
  zMobile,
  zPan,
  zPincode,
  zStateCode,
} from "../../../../lib/indian-ids"

const text = (max: number) => z.string().trim().min(1).max(max)

export const SellerRegister = z
  .object({
    name: text(120),
    phone: zMobile,
    display_name: text(120),
  })
  .strict()

export const SellerBusinessStep = z
  .object({
    business_type: z.enum(["individual", "proprietorship", "partnership", "llp", "private_limited", "public_limited"]),
    legal_name: text(200),
    display_name: text(120),
    gstin: zGstin,
    pan: zPan,
    city: text(80),
    state: zStateCode,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (panFromGstin(v.gstin) !== v.pan) {
      ctx.addIssue({ code: "custom", path: ["pan"], message: "This PAN doesn't match the PAN inside your GSTIN." })
    }
    if (stateFromGstin(v.gstin) !== v.state) {
      ctx.addIssue({ code: "custom", path: ["state"], message: "Your GSTIN is registered in a different state." })
    }
  })

const Address = z
  .object({
    contact_name: text(120),
    phone: zMobile,
    address_1: text(200),
    address_2: z.string().trim().max(200).nullable().optional(),
    landmark: z.string().trim().max(120).nullable().optional(),
    city: text(80),
    state: zStateCode,
    pincode: zPincode,
  })
  .strict()

export const SellerPickupStep = z
  .object({
    pickup: Address,
    registered: Address.nullable().optional(),
  })
  .strict()

// Settings (#131): the pickup address on its own, with the password again: goods are collected from there.
export const SellerPickupChange = z.object({ pickup: Address, current_password: z.string().min(1, "Enter your password.").max(200) }).strict()

const BankFields = z
  .object({
    account_holder: text(120),
    account_number: z.string().transform((v) => v.replace(/\s+/g, "")).pipe(z.string().regex(BANK_ACCOUNT, "Enter a 9–18 digit account number.")),
    confirm_account_number: z.string().transform((v) => v.replace(/\s+/g, "")),
    ifsc: zIfsc,
  })
  .strict()
const sameAccountNumber = (v: { account_number: string; confirm_account_number: string }) => v.account_number === v.confirm_account_number
const mismatch = { path: ["confirm_account_number"], message: "The account numbers don't match." }

export const SellerBankStep = BankFields.refine(sameAccountNumber, mismatch)
// Settings (#131): moving payouts needs the password again.
export const SellerBankChange = BankFields.extend({ current_password: z.string().min(1, "Enter your password.").max(200) }).strict().refine(sameAccountNumber, mismatch)

export type SellerRegisterType = z.infer<typeof SellerRegister>
export type SellerBusinessStepType = z.infer<typeof SellerBusinessStep>
export type SellerPickupStepType = z.infer<typeof SellerPickupStep>
export type SellerPickupChangeType = z.infer<typeof SellerPickupChange>
export type SellerBankChangeType = z.infer<typeof SellerBankChange>
export type SellerBankStepType = z.infer<typeof SellerBankStep>

const SELLING_CATEGORIES = [
  "mens-wear",
  "womens-wear",
  "ethnic-wear",
  "fabrics",
  "footwear",
  "bags",
  "accessories",
  "skin-care",
  "hair-care",
] as const

export const SellerDocumentProfile = z
  .object({
    selling_categories: z.array(z.enum(SELLING_CATEGORIES)).min(1).max(SELLING_CATEGORIES.length),
    sells_other_brands: z.boolean(),
    grievance_contact: z
      .object({
        name: text(120),
        phone: zMobile,
        email: z.email().transform((e) => e.toLowerCase()),
      })
      .strict(),
  })
  .strict()

export const SellerDocumentUpload = z
  .object({
    type: z.enum(["gst_certificate", "pan_card", "cancelled_cheque", "brand_authorisation", "cosmetic_licence"]),
  })
  .strict()

export type SellerDocumentProfileType = z.infer<typeof SellerDocumentProfile>
export type SellerDocumentUploadType = z.infer<typeof SellerDocumentUpload>
