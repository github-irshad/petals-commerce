import type { MedusaRequest } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { confirmCode, customerIdFor, IndianMobile, PHONE_PROVIDER, sendCode } from "./shopper-otp"
import { renewCustomerToken, sessionIdOf } from "./shopper-session"
import { changeShopperPhoneWorkflow } from "../workflows/change-shopper-phone"
import { setMessagePrefs } from "./messages/preferences"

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
export const EmailCode = z.object({ email: z.email().max(254) }).strict()
export const ConfirmEmail = z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code.") }).strict()
const SixDigits = z.string().regex(/^\d{6}$/, "Enter the 6-digit code.")
// Both numbers must prove themselves: a code from the current number (so a stolen or
// unattended session can't move the account away) and one from the new number.
export const ChangePhone = z.object({ phone: IndianMobile, code: SixDigits, current_code: SixDigits }).strict()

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
  await container.resolve(Modules.CUSTOMER).updateCustomers(customerId, { ...update, metadata: meta } as never)
  // Message choices live in their own model with consent times (#92), never in metadata.
  if (input.message_prefs !== undefined && Object.keys(input.message_prefs).length) await setMessagePrefs(container, customerId, input.message_prefs)
}

/** Texts a code to the new number. Whether it's free is checked only once the code proves the shopper holds it. */
export async function sendChangePhoneCode(container: MedusaContainer, customerId: string, phone: string) {
  const c = await load(container, customerId)
  if (c.phone === phone) throw new MedusaError(MedusaError.Types.INVALID_DATA, "That's already your number.")
  return sendCode(container, phone)
}

/** Texts a code to the account's current number: the first step of changing it. */
export async function sendCurrentPhoneCode(container: MedusaContainer, customerId: string) {
  const c = await load(container, customerId)
  if (!c.phone) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your account can't change its number here. Please contact support.")
  return sendCode(container, c.phone)
}

/**
 * Moves the account to a new number after a code from the current number and
 * one from the new number: the sign-in identity, the customer's phone, and
 * every other session is ended. The old number is told. Returns a fresh token
 * for this device. A shopper who no longer has the old number goes through
 * support.
 */
export async function changePhone(req: MedusaRequest, customerId: string, identityId: string, input: { phone: string; code: string; current_code: string }) {
  const container = req.scope
  const c = await load(container, customerId)
  const phone = input.phone
  if (!c.phone) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your account can't change its number here. Please contact support.")
  if (c.phone === phone) throw new MedusaError(MedusaError.Types.INVALID_DATA, "That's already your number.")
  try {
    await confirmCode(container, c.phone, input.current_code)
  } catch (e) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Code for your current number: ${(e as Error).message}`)
  }
  try {
    await confirmCode(container, phone, input.code)
  } catch (e) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Code for your new number: ${(e as Error).message}`)
  }
  if (await customerIdFor(container, phone)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This number is already linked to another account.")
  }
  const [provider] = await container.resolve(Modules.AUTH).listProviderIdentities({ provider: PHONE_PROVIDER, auth_identity_id: identityId }, { select: ["id"] })
  if (!provider) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your account can't change its number here. Please contact support.")
  await changeShopperPhoneWorkflow(container).run({
    input: { customer_id: customerId, provider_identity_id: provider.id, identity_id: identityId, from: c.phone, to: phone, keep_session: sessionIdOf(req) },
  })
  // Tell the old number, so a change the owner didn't make is noticed. Best effort.
  await container
    .resolve(Modules.NOTIFICATION)
    .createNotifications({
      to: c.phone,
      channel: "sms",
      template: "shopper-phone-changed",
      trigger_type: "shopper-phone-changed",
      data: { new_phone_last4: phone.slice(-4) },
    })
    .catch(() => undefined)
  return { token: await renewCustomerToken(req, customerId, identityId) }
}
