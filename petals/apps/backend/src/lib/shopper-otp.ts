import crypto from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, generateJwtToken, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { SHOPPER_AUTH_MODULE } from "../modules/shopper-auth"
import type ShopperAuthModuleService from "../modules/shopper-auth/service"
import { otpLimits } from "./otp/limits"
import { otpSender } from "./otp/sender"

/*
 * Shopper sign-in with mobile number + one-time code (board #33, CLAUDE.md
 * Auth): no passwords. A correct code signs a known number in; for a new
 * number it returns a short-lived ticket to finish sign-up (name, optional
 * email, 18+ and privacy consent). Codes and tickets are stored as hashes.
 */

export const OTP = {
  length: 6,
  ttlMs: 5 * 60 * 1000,
  resendAfterMs: 30 * 1000,
  maxSendsPerHour: 5,
  maxAttempts: 3,
  lockMs: 15 * 60 * 1000,
  ticketTtlMs: 10 * 60 * 1000,
}
export const PHONE_PROVIDER = "phone_otp"

// Indian mobile numbers: 10 digits starting 6–9, with or without +91 / 0.
export const IndianMobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^(?:\+91|91|0)?[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number."))
  .transform((v) => `+91${v.slice(-10)}`)

export const SendOtp = z.object({ phone: IndianMobile }).strict()
export const VerifyOtp = z.object({ phone: IndianMobile, code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code.") }).strict()
export const CompleteSignup = z
  .object({
    ticket: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/),
    full_name: z.string().trim().min(2).max(120).refine((v) => !/[<>]/.test(v), "Use plain text."),
    email: z.email().max(254).optional(),
    adult: z.literal(true, "You need to be 18 or older to shop here."),
    privacy_consent: z.literal(true, "Please agree to the Terms and Privacy policy."),
    whatsapp_updates: z.boolean().optional(),
  })
  .strict()

const hash = (v: string) => crypto.createHash("sha256").update(v).digest("hex")
// Keyed, so a copy of the table alone can't be used to find live codes.
// Outside development and tests a dedicated OTP_HASH_SECRET is required (fail closed).
function otpKey(): string {
  const key = process.env.OTP_HASH_SECRET
  if (key && key.length >= 32) return key
  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") return key || "local-development-otp-key-not-for-production"
  throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Sign-in is not configured yet.")
}
const hashCode = (phone: string, code: string) => crypto.createHmac("sha256", otpKey()).update(`${phone}:${code}`).digest("hex")
const svc = (c: MedusaContainer) => c.resolve(SHOPPER_AUTH_MODULE) as ShopperAuthModuleService
const now = () => Date.now()
// Daily caps per number and the hourly spend cap for all numbers (board #36).
const limits = otpLimits()
const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0)

async function row(container: MedusaContainer, phone: string) {
  const [r] = await svc(container).listPhoneOtps({ phone }, { take: 1 })
  if (r) return r
  try {
    return await svc(container).createPhoneOtps({ phone })
  } catch {
    // Another request for the same new number created it first.
    const [again] = await svc(container).listPhoneOtps({ phone }, { take: 1 })
    if (again) return again
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "We couldn't send the code. Please try again.")
  }
}

/** Sends a new code. Returns seconds until another can be sent. */
export async function sendCode(container: MedusaContainer, phone: string): Promise<{ resend_in: number }> {
  const r = await row(container, phone)
  if (t(r.locked_until) > now()) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Too many wrong codes. Try again in ${Math.ceil((t(r.locked_until) - now()) / 60000)} minutes.`)
  }
  const wait = t(r.last_sent_at) + OTP.resendAfterMs - now()
  if (wait > 0) return { resend_in: Math.ceil(wait / 1000) }
  const inWindow = t(r.window_started_at) > now() - 60 * 60 * 1000
  if (inWindow && r.sends_in_window >= OTP.maxSendsPerHour) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many codes for this number. Please try again in an hour.")
  }
  const hasAccount = !!(await customerIdFor(container, phone))
  const sent = await limits.beforeSend(phone, container.resolve(ContainerRegistrationKeys.LOGGER), { hasAccount })
  const code = String(crypto.randomInt(0, 10 ** OTP.length)).padStart(OTP.length, "0")
  // The checks above give clear messages; this repeats them atomically so parallel requests send one code.
  const claimed = await svc(container).claimSend(phone, hashCode(phone, code), { ttlMs: OTP.ttlMs, resendAfterMs: OTP.resendAfterMs, maxPerHour: OTP.maxSendsPerHour })
  if (!claimed) {
    await sent.giveBack()
    return { resend_in: OTP.resendAfterMs / 1000 }
  }
  // Hourly pause for a new number: everything as usual, but no text (see lib/otp/limits).
  if (!sent.deliver) return { resend_in: OTP.resendAfterMs / 1000 }
  try {
    await otpSender().send(container, phone, code)
  } catch (e) {
    // Not delivered: the stored code is cleared (no guessing at it) and the
    // hourly total is given back; the number's daily count stays.
    await svc(container).updatePhoneOtps({ id: claimed.id, code_hash: null, expires_at: null })
    await sent.giveBackSpend()
    throw e
  }
  return { resend_in: OTP.resendAfterMs / 1000 }
}

async function customerIdFor(container: MedusaContainer, phone: string): Promise<{ customer_id: string; identity_id: string } | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "provider_identity",
    fields: ["auth_identity_id", "auth_identity.app_metadata"],
    filters: { provider: PHONE_PROVIDER, entity_id: phone },
  })
  const p = data[0] as { auth_identity_id: string; auth_identity?: { app_metadata?: Record<string, unknown> | null } } | undefined
  const customerId = p?.auth_identity?.app_metadata?.customer_id
  return p && typeof customerId === "string" ? { customer_id: customerId, identity_id: p.auth_identity_id } : null
}

function tokenFor(container: MedusaContainer, customerId: string, identityId: string) {
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const http = projectConfig.http as { jwtSecret?: string; jwtExpiresIn?: string }
  return generateJwtToken(
    { actor_id: customerId, actor_type: "customer", auth_identity_id: identityId, app_metadata: { customer_id: customerId } },
    { secret: http.jwtSecret!, expiresIn: http.jwtExpiresIn || "1d" }
  )
}

/**
 * Checks a code for a number: counts the attempt first (parallel guesses
 * can't get past the limit) and locks the number after the last wrong one.
 * Returns the phone_otp row id; throws for a wrong, expired or missing code.
 */
async function takeCode(container: MedusaContainer, phone: string, code: string): Promise<string> {
  const wrong = "That code isn't right. Check the SMS and try again."
  const lockedMsg = (until: Date | string | null) => `Too many wrong codes. Try again in ${Math.max(1, Math.ceil((t(until) - now()) / 60000))} minutes.`
  const taken = await svc(container).takeAttempt(phone, OTP.maxAttempts)
  if (!taken) {
    const [r] = await svc(container).listPhoneOtps({ phone }, { take: 1 })
    if (r && t(r.locked_until) > now()) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, lockedMsg(r.locked_until))
    if (r?.code_hash && t(r.expires_at) < now()) throw new MedusaError(MedusaError.Types.INVALID_DATA, "This code has expired. Ask for a new one.")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Ask for a new code first.")
  }
  const ok = crypto.timingSafeEqual(Buffer.from(taken.code_hash, "hex"), Buffer.from(hashCode(phone, code), "hex"))
  if (!ok) {
    const locked = taken.attempts >= OTP.maxAttempts
    if (locked) await svc(container).updatePhoneOtps({ id: taken.id, locked_until: new Date(now() + OTP.lockMs), code_hash: null, expires_at: null })
    throw new MedusaError(MedusaError.Types.INVALID_DATA, locked ? "Too many wrong codes. Try again in 15 minutes." : wrong)
  }
  return taken.id
}

/** A correct code for this number, used up (e.g. to confirm deleting the account, #39). */
export async function confirmCode(container: MedusaContainer, phone: string, code: string): Promise<void> {
  const id = await takeCode(container, phone, code)
  await svc(container).updatePhoneOtps({ id, code_hash: null, expires_at: null, attempts: 0 })
}

/** Checks a code: a token for a known number, or a sign-up ticket for a new one. */
export async function verifyCode(container: MedusaContainer, phone: string, code: string): Promise<{ token: string } | { signup_ticket: string }> {
  const r = { id: await takeCode(container, phone, code) }
  // A code works once.
  const known = await customerIdFor(container, phone)
  if (known) {
    await svc(container).updatePhoneOtps({ id: r.id, code_hash: null, expires_at: null, attempts: 0 })
    return { token: tokenFor(container, known.customer_id, known.identity_id) }
  }
  const ticket = crypto.randomBytes(32).toString("base64url")
  await svc(container).updatePhoneOtps({
    id: r.id,
    code_hash: null,
    expires_at: null,
    attempts: 0,
    signup_ticket_hash: hash(ticket),
    signup_ticket_expires_at: new Date(now() + OTP.ticketTtlMs),
  })
  return { signup_ticket: ticket }
}

/** Creates the customer for a verified new number and signs them in. */
export async function completeSignup(container: MedusaContainer, input: z.infer<typeof CompleteSignup>): Promise<{ token: string }> {
  const [r] = await svc(container).listPhoneOtps({ signup_ticket_hash: hash(input.ticket) }, { take: 1 })
  if (!r || t(r.signup_ticket_expires_at) < now()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This sign-up has timed out. Please start again with your number.")
  }
  const phone = r.phone
  // The ticket works once, cleared after the account exists (a taken email can be fixed and retried).
  const used = () => svc(container).updatePhoneOtps({ id: r.id, signup_ticket_hash: null, signup_ticket_expires_at: null })
  // Another tab may have finished first.
  const existing = await customerIdFor(container, phone)
  if (existing) {
    await used()
    return { token: tokenFor(container, existing.customer_id, existing.identity_id) }
  }

  const [first, ...rest] = input.full_name.split(/\s+/)
  const customers = container.resolve(Modules.CUSTOMER)
  const auth = container.resolve(Modules.AUTH)
  const consentAt = new Date().toISOString()
  let customer: { id: string }
  try {
    customer = (await customers.createCustomers({
    first_name: first,
    last_name: rest.join(" ") || null,
    phone,
    // The email isn't confirmed yet, so it doesn't go on the account (where it would
    // claim the address for receipts). Kept as unconfirmed until the shopper verifies it.
    email: null,
    has_account: true,
    metadata: {
      adult_confirmed_at: consentAt,
      privacy_consent_at: consentAt,
      whatsapp_updates: !!input.whatsapp_updates,
      ...(input.email ? { email_unconfirmed: input.email.toLowerCase() } : {}),
    },
  } as never)) as unknown as { id: string }
  } catch (e) {
    throw e
  }
  try {
    const identity = await auth.createAuthIdentities({
      provider_identities: [{ provider: PHONE_PROVIDER, entity_id: phone }],
      app_metadata: { customer_id: customer.id },
    })
    await used()
    return { token: tokenFor(container, customer.id, identity.id) }
  } catch (e) {
    // Undo the customer so the number can try again.
    await customers.deleteCustomers([customer.id]).catch(() => undefined)
    throw e
  }
}
