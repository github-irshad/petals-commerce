/**
 * Seller sign-up form rules, kept in step with the backend validators
 * (apps/backend/src/lib/indian-ids.ts and onboarding/validators.ts). The
 * backend checks everything again; these give friendly messages early.
 */
export const GSTIN = /^(0[1-9]|[1-3][0-9]|9[79])[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
export const PAN = /^[A-Z]{3}[ABCFGHLJPT][A-Z][0-9]{4}[A-Z]$/
export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/
export const PINCODE = /^[1-9][0-9]{5}$/
export const MOBILE = /^[6-9][0-9]{9}$/
export const BANK_ACCOUNT = /^[0-9]{9,18}$/
/** Udyam (MSME) registration number. */
export const UDYAM = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const upperNoSpace = (v: string) => v.replace(/\s+/g, "").toUpperCase()
export const digitsOnly = (v: string) => v.replace(/\D/g, "")
/** "+91 98470 12345" → "9847012345" */
export const normaliseMobile = (v: string) => digitsOnly(v).replace(/^(91|0)(?=[6-9]\d{9}$)/, "")

export const STATES: [code: string, name: string][] = [
  ["AN", "Andaman and Nicobar Islands"], ["AP", "Andhra Pradesh"], ["AR", "Arunachal Pradesh"], ["AS", "Assam"],
  ["BR", "Bihar"], ["CH", "Chandigarh"], ["CG", "Chhattisgarh"], ["DH", "Dadra and Nagar Haveli and Daman and Diu"],
  ["DL", "Delhi"], ["GA", "Goa"], ["GJ", "Gujarat"], ["HR", "Haryana"], ["HP", "Himachal Pradesh"],
  ["JK", "Jammu and Kashmir"], ["JH", "Jharkhand"], ["KA", "Karnataka"], ["KL", "Kerala"], ["LA", "Ladakh"],
  ["LD", "Lakshadweep"], ["MP", "Madhya Pradesh"], ["MH", "Maharashtra"], ["MN", "Manipur"], ["ML", "Meghalaya"],
  ["MZ", "Mizoram"], ["NL", "Nagaland"], ["OD", "Odisha"], ["PY", "Puducherry"], ["PB", "Punjab"],
  ["RJ", "Rajasthan"], ["SK", "Sikkim"], ["TN", "Tamil Nadu"], ["TS", "Telangana"], ["TR", "Tripura"],
  ["UP", "Uttar Pradesh"], ["UK", "Uttarakhand"], ["WB", "West Bengal"],
]

const GST_STATE: Record<string, string> = {
  "01": "JK", "02": "HP", "03": "PB", "04": "CH", "05": "UK", "06": "HR", "07": "DL", "08": "RJ", "09": "UP",
  "10": "BR", "11": "SK", "12": "AR", "13": "NL", "14": "MN", "15": "MZ", "16": "TR", "17": "ML", "18": "AS",
  "19": "WB", "20": "JH", "21": "OD", "22": "CG", "23": "MP", "24": "GJ", "26": "DH", "27": "MH", "28": "AP",
  "29": "KA", "30": "GA", "31": "LD", "32": "KL", "33": "TN", "34": "PY", "35": "AN", "36": "TS", "37": "AP",
  "38": "LA",
}
export const stateFromGstin = (gstin: string) => GST_STATE[gstin.slice(0, 2)] ?? null
export const panFromGstin = (gstin: string) => gstin.slice(2, 12)

export const BUSINESS_TYPES: [value: string, label: string][] = [
  ["individual", "Individual"],
  ["proprietorship", "Proprietorship"],
  ["partnership", "Partnership"],
  ["llp", "LLP"],
  ["private_limited", "Private limited"],
  ["public_limited", "Public limited"],
]

export const SELLING_CATEGORIES: [value: string, label: string][] = [
  ["womens-wear", "Women's wear"],
  ["mens-wear", "Men's wear"],
  ["ethnic-wear", "Ethnic wear"],
  ["fabrics", "Fabrics"],
  ["footwear", "Footwear"],
  ["bags", "Bags"],
  ["accessories", "Accessories"],
  ["skin-care", "Skin care"],
  ["hair-care", "Hair care"],
]

export const STEPS = [
  { key: "business", label: "Business", title: "Tell us about your business" },
  { key: "pickup-address", label: "Pickup address", title: "Where do we collect orders?" },
  { key: "bank", label: "Bank account", title: "Where should we pay you?" },
  { key: "documents", label: "Documents", title: "Upload your documents" },
  { key: "agreement", label: "Agreement", title: "Sign the seller agreement" },
] as const
export type StepKey = (typeof STEPS)[number]["key"]

/** Seller password rule (backend sellerPasswordRule): 12+ characters, letters and digits, not the email name. */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < 12) return "Use at least 12 characters."
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) return "Use letters and at least one number."
  const name = email.split("@")[0]?.toLowerCase()
  if (name && name.length >= 3 && password.toLowerCase().includes(name)) return "Don't use your email name in the password."
  return null
}
