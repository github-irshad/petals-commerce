"use server"

import { backend, clearSellerToken, ensureSellerDevice, getSellerToken, setSellerToken } from "./session"
import {
  BANK_ACCOUNT,
  BUSINESS_TYPES,
  EMAIL,
  GSTIN,
  IFSC,
  MOBILE,
  PAN,
  PINCODE,
  SELLING_CATEGORIES,
  STATES,
  digitsOnly,
  normaliseMobile,
  panFromGstin,
  passwordProblem,
  stateFromGstin,
  upperNoSpace,
} from "./rules"
import type { ActionResult, Onboarding } from "./types"

/*
 * Seller Centre server actions (board #101). Inputs are checked here with
 * the same rules as the backend so people get field-level messages; the
 * backend validates everything again. Only whitelisted fields are sent.
 */

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "")
const humanHeader = (token?: string): Record<string, string> =>
  token ? { "x-turnstile-token": token.slice(0, 2048) } : {}
const fail = (errors: Record<string, string>): ActionResult => ({ ok: false, errors })

async function call(path: string, body: unknown): Promise<ActionResult> {
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend<{ onboarding: Onboarding }>(path, { token, body })
  if (res.ok) return { ok: true, onboarding: res.data.onboarding }
  return { ok: false, sessionExpired: res.status === 401, message: res.message }
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

export type SignUpInput = {
  email: string
  password: string
  name: string
  phone: string
  display_name: string
  turnstile?: string
}

export async function signUpSeller(input: SignUpInput): Promise<ActionResult> {
  const email = str(input.email, 254).toLowerCase()
  const password = typeof input.password === "string" ? input.password.slice(0, 200) : ""
  const name = str(input.name, 120)
  const phone = normaliseMobile(str(input.phone, 20))
  const display_name = str(input.display_name, 120)
  const errors: Record<string, string> = {}
  if (!name) errors.name = "Enter your name."
  if (!display_name) errors.display_name = "Enter your shop or brand name."
  if (!EMAIL.test(email)) errors.email = "Enter an email address like name@business.in."
  if (!MOBILE.test(phone)) errors.phone = "Enter a 10-digit mobile number."
  const pw = passwordProblem(password, email)
  if (pw) errors.password = pw
  if (Object.keys(errors).length) return fail(errors)

  // 1) A seller login. 2) The seller account. 3) A fresh login that carries the seller.
  const reg = await backend<{ token: string }>("/auth/seller_user/emailpass/register", {
    body: { email, password },
    headers: humanHeader(input.turnstile),
  })
  // One message for every failure, so the form can't be used to find out
  // which emails already have an account.
  if (!reg.ok) {
    return {
      ok: false,
      message:
        reg.status === 429 || reg.status === 0
          ? reg.message
          : "We couldn't create this account. If you've applied before, sign in instead.",
    }
  }
  const firstToken = reg.data.token
  await ensureSellerDevice()
  const seller = await backend("/seller/v1/register", { token: firstToken, body: { name, phone, display_name } })
  if (!seller.ok && !/already has a seller account/i.test(seller.message)) {
    return { ok: false, message: seller.message }
  }
  const signed = await backend<{ token: string }>("/auth/seller_user/emailpass", { body: { email, password } })
  if (!signed.ok) return { ok: false, message: "Your account is ready. Please sign in to continue." }
  await setSellerToken(signed.data.token)
  return { ok: true }
}

export async function signInSeller(input: { email: string; password: string; turnstile?: string }): Promise<ActionResult> {
  const email = str(input.email, 254).toLowerCase()
  const password = typeof input.password === "string" ? input.password.slice(0, 200) : ""
  const errors: Record<string, string> = {}
  if (!EMAIL.test(email)) errors.email = "Enter the email you signed up with."
  if (!password) errors.password = "Enter your password."
  if (Object.keys(errors).length) return fail(errors)
  const res = await backend<{ token: string }>("/auth/seller_user/emailpass", {
    body: { email, password },
    headers: humanHeader(input.turnstile),
  })
  if (!res.ok) {
    return {
      ok: false,
      message: res.status === 401 ? "That email and password don't match. Try again, or contact seller support if you've forgotten your password." : res.message,
    }
  }
  // A login whose sign-up stopped before the seller account was made.
  if (!hasSellerActor(res.data.token)) {
    return { ok: false, message: "Your sign-up didn't finish. Contact seller support and we'll complete it with you." }
  }
  await ensureSellerDevice()
  await setSellerToken(res.data.token)
  return { ok: true }
}

/** Reads (doesn't verify) the token's actor id; the backend verifies it on every call. */
function hasSellerActor(token: string): boolean {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"))
    return typeof payload?.actor_id === "string" && payload.actor_id.length > 0
  } catch {
    return false
  }
}

export async function signOutSeller(): Promise<void> {
  await clearSellerToken()
}

// ---------------------------------------------------------------------------
// Steps 1–4
// ---------------------------------------------------------------------------

export type BusinessInput = {
  business_type: string
  legal_name: string
  display_name: string
  gstin: string
  pan: string
  city: string
  state: string
}

export async function saveBusiness(input: BusinessInput): Promise<ActionResult> {
  const v = {
    business_type: str(input.business_type, 40),
    legal_name: str(input.legal_name, 200),
    display_name: str(input.display_name, 120),
    gstin: upperNoSpace(str(input.gstin, 30)),
    pan: upperNoSpace(str(input.pan, 20)),
    city: str(input.city, 80),
    state: str(input.state, 4),
  }
  const errors: Record<string, string> = {}
  if (!BUSINESS_TYPES.some(([k]) => k === v.business_type)) errors.business_type = "Choose your business type."
  if (!GSTIN.test(v.gstin)) errors.gstin = "Enter your 15-character GSTIN, e.g. 32ABCDE1234F1Z5."
  if (!PAN.test(v.pan)) errors.pan = "Enter your 10-character PAN, e.g. ABCDE1234F."
  else if (GSTIN.test(v.gstin) && panFromGstin(v.gstin) !== v.pan) errors.pan = "This PAN doesn't match the PAN inside your GSTIN."
  if (!v.legal_name) errors.legal_name = "Enter the legal name on your GST registration."
  if (!v.display_name) errors.display_name = "Enter the name to show on invoices."
  if (!v.city) errors.city = "Enter your city."
  if (!STATES.some(([k]) => k === v.state)) errors.state = "Choose your state."
  else if (GSTIN.test(v.gstin) && stateFromGstin(v.gstin) !== v.state) errors.state = "Your GSTIN is registered in a different state."
  if (Object.keys(errors).length) return fail(errors)
  return call("/seller/v1/onboarding/business", v)
}

export type AddressInput = {
  contact_name: string
  phone: string
  address_1: string
  address_2?: string
  landmark?: string
  city: string
  state: string
  pincode: string
}

function cleanAddress(a: AddressInput, prefix: string, errors: Record<string, string>) {
  const v = {
    contact_name: str(a?.contact_name, 120),
    phone: normaliseMobile(str(a?.phone, 20)),
    address_1: str(a?.address_1, 200),
    address_2: str(a?.address_2, 200) || null,
    landmark: str(a?.landmark, 120) || null,
    city: str(a?.city, 80),
    state: str(a?.state, 4),
    pincode: digitsOnly(str(a?.pincode, 10)),
  }
  if (!v.contact_name) errors[`${prefix}contact_name`] = "Enter who we should ask for at pickup."
  if (!MOBILE.test(v.phone)) errors[`${prefix}phone`] = "Enter a 10-digit mobile number."
  if (!v.address_1) errors[`${prefix}address_1`] = "Enter the building and street."
  if (!v.city) errors[`${prefix}city`] = "Enter the city."
  if (!STATES.some(([k]) => k === v.state)) errors[`${prefix}state`] = "Choose the state."
  if (!PINCODE.test(v.pincode)) errors[`${prefix}pincode`] = "Enter a 6-digit pincode."
  return v
}

export async function savePickupAddress(input: { pickup: AddressInput; registered?: AddressInput | null }): Promise<ActionResult> {
  const errors: Record<string, string> = {}
  const pickup = cleanAddress(input.pickup, "pickup_", errors)
  const registered = input.registered ? cleanAddress(input.registered, "registered_", errors) : null
  if (Object.keys(errors).length) return fail(errors)
  return call("/seller/v1/onboarding/pickup-address", { pickup, registered })
}

export async function saveBank(input: {
  account_holder: string
  account_number: string
  confirm_account_number: string
  ifsc: string
}): Promise<ActionResult> {
  const v = {
    account_holder: str(input.account_holder, 120),
    account_number: digitsOnly(str(input.account_number, 30)),
    confirm_account_number: digitsOnly(str(input.confirm_account_number, 30)),
    ifsc: upperNoSpace(str(input.ifsc, 20)),
  }
  const errors: Record<string, string> = {}
  if (!v.account_holder) errors.account_holder = "Enter the name exactly as the bank has it."
  if (!BANK_ACCOUNT.test(v.account_number)) errors.account_number = "Enter a 9 to 18 digit account number."
  if (v.confirm_account_number !== v.account_number) errors.confirm_account_number = "The account numbers don't match."
  if (!IFSC.test(v.ifsc)) errors.ifsc = "Enter the 11-character IFSC, e.g. SBIN0001234."
  if (Object.keys(errors).length) return fail(errors)
  return call("/seller/v1/onboarding/bank", v)
}

export async function saveDocumentProfile(input: {
  selling_categories: string[]
  sells_other_brands: boolean | null
  grievance_contact: { name: string; phone: string; email: string }
}): Promise<ActionResult> {
  const known = new Set(SELLING_CATEGORIES.map(([k]) => k))
  const v = {
    selling_categories: Array.isArray(input.selling_categories)
      ? Array.from(new Set(input.selling_categories.filter((c) => typeof c === "string" && known.has(c))))
      : [],
    sells_other_brands: input.sells_other_brands,
    grievance_contact: {
      name: str(input.grievance_contact?.name, 120),
      phone: normaliseMobile(str(input.grievance_contact?.phone, 20)),
      email: str(input.grievance_contact?.email, 254).toLowerCase(),
    },
  }
  const errors: Record<string, string> = {}
  if (!v.selling_categories.length) errors.selling_categories = "Choose at least one thing you sell."
  if (typeof v.sells_other_brands !== "boolean") errors.sells_other_brands = "Tell us whether you sell other brands."
  if (!v.grievance_contact.name) errors.grievance_name = "Enter who handles customer complaints."
  if (!MOBILE.test(v.grievance_contact.phone)) errors.grievance_phone = "Enter a 10-digit mobile number."
  if (!EMAIL.test(v.grievance_contact.email)) errors.grievance_email = "Enter an email address like care@business.in."
  if (Object.keys(errors).length) return fail(errors)
  return call("/seller/v1/onboarding/documents/profile", v)
}

// ---------------------------------------------------------------------------
// Email confirmation by code (#201)
// ---------------------------------------------------------------------------

export async function sendEmailCode(): Promise<ActionResult & { sentTo?: string }> {
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true }
  const res = await backend<{ sent_to: string }>("/seller/v1/email/send-code", { token, body: {} })
  if (res.ok) return { ok: true, sentTo: res.data.sent_to }
  return { ok: false, sessionExpired: res.status === 401, message: res.message }
}

export async function verifyEmailCode(input: { code: string }): Promise<ActionResult> {
  const code = digitsOnly(str(input.code, 12))
  if (!/^\d{6}$/.test(code)) return fail({ code: "Enter the 6-digit code from the email." })
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true }
  const res = await backend("/seller/v1/email/verify", { token, body: { code } })
  if (res.ok) return { ok: true }
  return { ok: false, sessionExpired: res.status === 401, errors: { code: res.message } }
}

// ---------------------------------------------------------------------------
// Step 5: seller agreement (#103)
// ---------------------------------------------------------------------------

export async function acceptAgreement(input: { version: string; signed_name: string; agree: boolean }): Promise<ActionResult & { submitted?: boolean }> {
  const signed_name = str(input.signed_name, 120)
  const errors: Record<string, string> = {}
  if (input.agree !== true) errors.agree = "Tick the box to accept the agreement."
  if (signed_name.length < 2) errors.signed_name = "Type your full name as your signature."
  if (Object.keys(errors).length) return fail(errors)
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true }
  const res = await backend<{ submitted: boolean; onboarding: Onboarding }>("/seller/v1/agreement/accept", {
    token,
    body: { version: str(input.version, 20), signed_name, agree: true },
  })
  if (res.ok) return { ok: true, submitted: res.data.submitted, onboarding: res.data.onboarding }
  return { ok: false, sessionExpired: res.status === 401, message: res.message }
}
