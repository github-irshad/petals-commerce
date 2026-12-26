import { BANK_ACCOUNT, IFSC, MOBILE, PINCODE, STATES, digitsOnly, normaliseMobile, upperNoSpace } from "./rules"

/*
 * Cleaning and checking of details used by both sign-up and Settings, with
 * the same rules as the backend (which checks everything again).
 */

export const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "")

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

export function cleanAddress(a: AddressInput, prefix: string, errors: Record<string, string>) {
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

export type BankInput = { account_holder: string; account_number: string; confirm_account_number: string; ifsc: string }

export function cleanBank(input: BankInput) {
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
  return { v, errors }
}
