import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { confirmCode, customerIdFor, IndianMobile, PHONE_PROVIDER, sendCode } from "./shopper-otp"
import { customerToken } from "./shopper-session"
import { changeShopperPhoneWorkflow } from "../workflows/change-shopper-phone"

/*
 * Shopper profile (board #162, design: Account › Profile). Only these fields
 * can change; Medusa's own POST /store/customers/me is closed, as it would
 * let a shopper set their phone or overwrite their consent records.
 */

const plain = (max: number) => z.string().trim().max(max).refine((v) => !/[<>]/.test(v), "Use plain text.")

export const UpdateProfile = z
  .object({
    full_name: plain(120).pipe(z.string().min(2, "Enter your full name.")).optional(),
    // Kept unconfirmed until email verification (#34) confirms it.
    email: z.union([z.email().max(254), z.literal("")]).optional(),
    birthday: z
      .union([
        z.iso.date().refine((d) => {
          const t = new Date(`${d}T00:00:00Z`).getTime()
          return t < Date.now() && t > Date.UTC(1900, 0, 1)
        }, "Enter a real date of birth."),
        z.literal(""),
      ])
      .optional(),
    sizes: z.object({ top: plain(20).optional(), bottom: plain(20).optional(), shoe: plain(20).optional() }).strict().optional(),
    // Order updates are always on; these two are the shopper's choice.
    message_prefs: z.object({ picks: z.boolean().optional(), offers: z.boolean().optional() }).strict().optional(),
  })
  .strict()

export const PhoneCode = z.object({ phone: IndianMobile }).strict()
export const ChangePhone = z.object({ phone: IndianMobile, code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code.") }).strict()

type Customer = { id: string; phone: string | null; metadata: Record<string, unknown> | null }

async function load(container: MedusaContainer, id: string): Promise<Customer> {
  return (await container.resolve(Modules.CUSTOMER).retrieveCustomer(id, { select: ["id", "phone", "metadata"] })) as Customer
}

export async function updateProfile(container: MedusaContainer, customerId: string, input: z.infer<typeof UpdateProfile>) {
  const c = await load(container, customerId)
  const meta: Record<string, unknown> = { ...(c.metadata ?? {}) }
  const update: Record<string, unknown> = {}
  if (input.full_name !== undefined) {
    const [first, ...rest] = input.full_name.split(/\s+/)
    update.first_name = first
    update.last_name = rest.join(" ") || null
  }
  if (input.email !== undefined) {
    if (input.email) meta.email_unconfirmed = input.email.toLowerCase()
    // Medusa merges metadata; an empty string removes the key.
    else meta.email_unconfirmed = ""
  }
  if (input.birthday !== undefined) {
    if (input.birthday) meta.birthday = input.birthday
    else meta.birthday = ""
  }
  if (input.sizes !== undefined) {
    const sizes = Object.fromEntries(Object.entries(input.sizes).filter(([, v]) => v))
    if (Object.keys(sizes).length) meta.sizes = sizes
    else meta.sizes = ""
  }
  if (input.message_prefs !== undefined) {
    const prev = (meta.message_prefs ?? {}) as Record<string, unknown>
    meta.message_prefs = { ...prev, ...input.message_prefs }
  }
  await container.resolve(Modules.CUSTOMER).updateCustomers(customerId, { ...update, metadata: meta } as never)
}

/** Texts a code to the new number. Whether it's free is checked only once the code proves the shopper holds it. */
export async function sendChangePhoneCode(container: MedusaContainer, customerId: string, phone: string) {
  const c = await load(container, customerId)
  if (c.phone === phone) throw new MedusaError(MedusaError.Types.INVALID_DATA, "That's already your number.")
  return sendCode(container, phone)
}

/**
 * Moves the account to a new number after its code: the sign-in identity,
 * the customer's phone, and every other session is ended. Returns a fresh
 * token for this device.
 */
export async function changePhone(container: MedusaContainer, customerId: string, identityId: string, phone: string, code: string) {
  const c = await load(container, customerId)
  if (c.phone === phone) throw new MedusaError(MedusaError.Types.INVALID_DATA, "That's already your number.")
  await confirmCode(container, phone, code)
  if (await customerIdFor(container, phone)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This number is already linked to another account.")
  }
  const [provider] = await container.resolve(Modules.AUTH).listProviderIdentities({ provider: PHONE_PROVIDER, auth_identity_id: identityId }, { select: ["id"] })
  if (!provider || !c.phone) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your account can't change its number here. Please contact support.")
  await changeShopperPhoneWorkflow(container).run({
    input: { customer_id: customerId, provider_identity_id: provider.id, identity_id: identityId, from: c.phone, to: phone },
  })
  return { token: await customerToken(container, customerId, identityId) }
}
