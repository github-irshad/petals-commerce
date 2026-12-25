import { MedusaError } from "@medusajs/framework/utils"

/*
 * The GST invoice format (#90), in ONE place so the CA review (#126) can
 * change it without touching the issuing code: document numbers, the
 * financial year, the wording printed on the invoice and credit note, and
 * the SAC used for the delivery charge. Everything here is a placeholder
 * until the CA signs it off (docs/architecture.md, "GST invoices").
 */

/** GST rule 46(b): a document number is at most 16 characters (letters, digits, "-" and "/"), unique per GSTIN per financial year. */
export const MAX_NUMBER_LENGTH = 16
export const MIN_DIGITS = 5

export type DocType = "invoice" | "credit_note"

/** A seller's prefix: state code + two characters (KL01, KL02 ... KL99, KLA0 ... KLZZ). */
export function sellerPrefix(state: string, n: number): string {
  const code = state.toUpperCase().replace(/^IN-/, "")
  if (!/^[A-Z]{2}$/.test(code)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "The seller's state is missing.")
  if (!Number.isInteger(n) || n < 1) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid prefix number.")
  if (n <= 99) return `${code}${String(n).padStart(2, "0")}`
  const rest = n - 100
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  if (rest >= alphabet.length * digits.length) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "No invoice prefixes left for this state.")
  return `${code}${alphabet[Math.floor(rest / digits.length)]}${digits[rest % digits.length]}`
}

/** The Indian financial year (1 April to 31 March, India time) of a moment, as "2627" for 2026-27. */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + 5.5 * 3_600_000)
  const y = ist.getUTCFullYear()
  const start = ist.getUTCMonth() >= 3 ? y : y - 1
  return `${String(start % 100).padStart(2, "0")}${String((start + 1) % 100).padStart(2, "0")}`
}

/** The invoice date printed (India time), yyyy-mm-dd. */
export const istDate = (at: Date) => new Date(at.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)

/**
 * The document number: KL01/2627/00001 for an invoice, KL01C/2627/00001 for
 * a credit note (its own series). Refused when it would pass 16 characters.
 */
export function documentNumber(type: DocType, prefix: string, fy: string, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid document sequence.")
  const number = `${prefix}${type === "credit_note" ? "C" : ""}/${fy}/${String(sequence).padStart(MIN_DIGITS, "0")}`
  if (number.length > MAX_NUMBER_LENGTH || !/^[A-Z0-9/-]+$/.test(number)) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Document number ${number} is longer than ${MAX_NUMBER_LENGTH} characters; this seller's series for ${fy} is full.`)
  }
  return number
}

/** Words printed on the documents. The CA review (#126) may change these. */
export const INVOICE_TEXT = {
  invoice_title: "Tax Invoice",
  credit_note_title: "Credit Note",
  marketplace: "Selected by Mike",
  sold_via: (seller: string) => `Sold by ${seller} via Selected by Mike`,
  reverse_charge: "Tax payable on reverse charge: No",
  original: "Original for recipient",
  footer: "This is a computer-generated document and needs no signature.",
  signatory: (seller: string) => `For ${seller}: Authorised signatory`,
  prices_note: "Amounts in Indian rupees (INR).",
}

/** SAC printed on the delivery charge line (courier services). CA to confirm (#126). */
export const DELIVERY_SAC = "996812"
export const DELIVERY_LINE_TITLE = "Delivery charge"
