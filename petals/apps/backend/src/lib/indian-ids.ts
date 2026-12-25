/**
 * Format checks for Indian business identifiers. These only check the
 * shape; whether a GSTIN/PAN/account is real is verified by the admin
 * (manual at launch, providers later: ADR-003, decision 12 Dec 2026).
 */
import { z } from "@medusajs/framework/zod"

// 2-digit state code, 10-char PAN, entity number, "Z", check character
export const GSTIN = /^(0[1-9]|[1-3][0-9]|9[79])[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
export const PAN = /^[A-Z]{3}[ABCFGHLJPT][A-Z][0-9]{4}[A-Z]$/
export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/
export const PINCODE = /^[1-9][0-9]{5}$/
export const INDIAN_MOBILE = /^[6-9][0-9]{9}$/
export const BANK_ACCOUNT = /^[0-9]{9,18}$/

/** GST state codes → ISO 3166-2 state codes (without "IN-"). */
export const GST_STATE_CODES: Record<string, string> = {
  "01": "JK", "02": "HP", "03": "PB", "04": "CH", "05": "UK", "06": "HR", "07": "DL",
  "08": "RJ", "09": "UP", "10": "BR", "11": "SK", "12": "AR", "13": "NL", "14": "MN",
  "15": "MZ", "16": "TR", "17": "ML", "18": "AS", "19": "WB", "20": "JH", "21": "OD",
  "22": "CG", "23": "MP", "24": "GJ", "26": "DH", "27": "MH", "28": "AP", "29": "KA",
  "30": "GA", "31": "LD", "32": "KL", "33": "TN", "34": "PY", "35": "AN", "36": "TS",
  "37": "AP", "38": "LA", "97": "OT",
}

export const STATE_CODES = [...new Set(Object.values(GST_STATE_CODES))].filter((s) => s !== "OT")

/** Upper-cases and strips spaces. */
export const upperNoSpace = (v: string) => v.replace(/\s+/g, "").toUpperCase()

export const zGstin = z.string().transform(upperNoSpace).pipe(z.string().regex(GSTIN, "Enter a valid 15-character GSTIN."))
export const zPan = z.string().transform(upperNoSpace).pipe(z.string().regex(PAN, "Enter a valid 10-character PAN."))
export const zIfsc = z.string().transform(upperNoSpace).pipe(z.string().regex(IFSC, "Enter a valid 11-character IFSC."))
export const zPincode = z.string().trim().regex(PINCODE, "Enter a 6-digit pincode.")
export const zMobile = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^(\+91|0)/, ""))
  .pipe(z.string().regex(INDIAN_MOBILE, "Enter a 10-digit mobile number."))
export const zStateCode = z.string().trim().toUpperCase().pipe(z.enum(STATE_CODES as [string, ...string[]]))

/** The PAN embedded in a GSTIN (characters 3–12). */
export const panFromGstin = (gstin: string) => gstin.slice(2, 12)
/** The state (ISO code) a GSTIN is registered in. */
export const stateFromGstin = (gstin: string) => GST_STATE_CODES[gstin.slice(0, 2)]

/** State and union territory names by ISO code (for invoices, #90). */
export const STATE_NAMES: Record<string, string> = {
  AN: "Andaman and Nicobar Islands", AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CH: "Chandigarh",
  CG: "Chhattisgarh", DH: "Dadra and Nagar Haveli and Daman and Diu", DL: "Delhi", GA: "Goa", GJ: "Gujarat", HR: "Haryana",
  HP: "Himachal Pradesh", JK: "Jammu and Kashmir", JH: "Jharkhand", KA: "Karnataka", KL: "Kerala", LA: "Ladakh", LD: "Lakshadweep",
  MP: "Madhya Pradesh", MH: "Maharashtra", MN: "Manipur", ML: "Meghalaya", MZ: "Mizoram", NL: "Nagaland", OD: "Odisha",
  PY: "Puducherry", PB: "Punjab", RJ: "Rajasthan", SK: "Sikkim", TN: "Tamil Nadu", TS: "Telangana", TR: "Tripura",
  UP: "Uttar Pradesh", UK: "Uttarakhand", WB: "West Bengal",
}

/** "32-Kerala": the GST state code and name printed as place of supply. */
export function gstStateLabel(state: string | null | undefined): string {
  const code = (state ?? "").toUpperCase().replace(/^IN-/, "")
  const gst = Object.entries(GST_STATE_CODES).filter(([, s]) => s === code).map(([n]) => n).pop()
  const name = STATE_NAMES[code] ?? code
  return gst ? `${gst}-${name}` : name
}
