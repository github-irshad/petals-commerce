import type { Logger } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { STATE_NAMES, zMobile } from "./indian-ids"
import { decrypt } from "./sensitive-data"

/*
 * What shoppers may see about a seller before buying and on their order
 * (#281): E-Commerce Rules 5(3)(a), 5(3)(e) and 6(5). This list is the only
 * way seller details reach the shop, field by field: PAN, bank details, the
 * owner's own phone and email, the pickup contact and the landmark never do.
 */

/** Fields to ask Query for, to build the public details. */
export const PUBLIC_SELLER_FIELDS = [
  "seller.display_name",
  "seller.legal_name",
  "seller.business_type",
  "seller.gstin_encrypted",
  "seller.msme_number",
  "seller.website",
  "seller.grievance_contact",
  "seller.addresses.type",
  "seller.addresses.address_1",
  "seller.addresses.address_2",
  "seller.addresses.city",
  "seller.addresses.state",
  "seller.addresses.pincode",
]

export type PublicSellerDetails = {
  legal_name: string | null
  business_type: string | null
  address: string | null
  contact: { name: string; phone: string; email: string } | null
  website: string | null
  gstin: string | null
  msme_number: string | null
}

type Address = { type?: string; address_1?: string | null; address_2?: string | null; city?: string | null; state?: string | null; pincode?: string | null }
export type PublicSellerSource = {
  legal_name?: string | null
  business_type?: string | null
  gstin_encrypted?: string | null
  msme_number?: string | null
  website?: string | null
  grievance_contact?: unknown
  addresses?: (Address | null)[] | null
}

/** The registered address when there is one, else the pickup address: the same choice as on invoices. */
function addressLine(addresses: PublicSellerSource["addresses"]): string | null {
  const a = addresses?.find((x) => x?.type === "registered") ?? addresses?.find((x) => x?.type === "pickup")
  if (!a) return null
  const state = STATE_NAMES[(a.state ?? "").toUpperCase()] ?? a.state
  return [a.address_1, a.address_2, [a.city, a.pincode].filter(Boolean).join(" "), state].filter(Boolean).join(", ") || null
}

export function publicSellerDetails(s: PublicSellerSource, logger?: Pick<Logger, "error">): PublicSellerDetails {
  const c = s.grievance_contact as { name?: string; phone?: string; email?: string } | null | undefined
  let gstin: string | null = null
  try {
    gstin = s.gstin_encrypted ? decrypt(s.gstin_encrypted) : null
  } catch (e) {
    // A key problem must not take the product page down.
    logger?.error(`Seller details: a GSTIN couldn't be read: ${(e as Error).message}`)
  }
  return {
    legal_name: s.legal_name ?? null,
    business_type: s.business_type ?? null,
    address: addressLine(s.addresses),
    contact: c?.name && c.phone && c.email ? { name: c.name, phone: c.phone, email: c.email } : null,
    website: s.website ?? null,
    gstin,
    msme_number: s.msme_number ?? null,
  }
}

/** Udyam registration number, e.g. UDYAM-KL-01-0012345. */
export const UDYAM = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/

const website = z
  .string()
  .trim()
  .max(200)
  .transform((v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`))
  .refine((v) => {
    try {
      const u = new URL(v)
      return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port && /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)
    } catch {
      return false
    }
  }, "Enter a website address, e.g. www.example.com.")
  .transform((v) => new URL(v).href.replace(/\/$/, ""))

/** Seller Centre → Settings → Business: the public details a seller can change at once. */
export const SellerPublicDetails = z
  .object({
    contact: z.object({ name: z.string().trim().min(1).max(120).regex(/^[^<>]*$/, "Use plain text."), phone: zMobile, email: z.email().max(200).transform((e) => e.toLowerCase()) }).strict(),
    website: website.nullable(),
    msme_number: z
      .string()
      .transform((v) => v.replace(/\s+/g, "").toUpperCase())
      .pipe(z.string().regex(UDYAM, "Enter a Udyam number like UDYAM-KL-01-0012345."))
      .nullable(),
  })
  .strict()
export type SellerPublicDetailsType = z.infer<typeof SellerPublicDetails>
