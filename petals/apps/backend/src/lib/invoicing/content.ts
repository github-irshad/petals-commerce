import { MedusaError } from "@medusajs/framework/utils"
import { DELIVERY_LINE_TITLE, DELIVERY_SAC, INVOICE_TEXT } from "./format"

/*
 * What a GST invoice or credit note says (#90): pure, no database, so it
 * is unit tested. Amounts come from the seller order exactly as Medusa
 * priced and taxed it at checkout (GST by the seller's state, #196): a
 * line's taxable value is its total less its tax, and the tax is shared
 * across its tax lines (CGST + SGST/UTGST, or IGST) by rate, in paise.
 */

export type TaxCode = "CGST" | "SGST" | "UTGST" | "IGST"
export type Party = { name: string; company: string | null; gstin: string | null; address: string[]; state: string; state_label: string }
export type DocLine = {
  kind: "item" | "delivery"
  description: string
  hsn: string | null
  quantity: number
  taxable_value: number
  taxes: { code: TaxCode; rate: number; amount: number }[]
  total: number
  /** Credit notes: which invoice line this credits. */
  invoice_line?: number
}
export type Totals = { taxable_value: number; cgst: number; sgst: number; utgst: number; igst: number; tax_total: number; total: number }

export type DocumentContent = {
  version: 1
  type: "invoice" | "credit_note"
  title: string
  number: string
  date: string
  financial_year: string
  order_number: string | null
  /** The seller's GSTIN is kept encrypted (ADR-005) and only decrypted to print: `gstin` is null here. */
  supplier: Party & { trade_name: string; gstin_encrypted: string | null }
  buyer: Party
  ship_to: Party | null
  place_of_supply: string
  lines: DocLine[]
  totals: Totals
  /** Credit notes: the invoice it corrects and why. */
  against?: { invoice_number: string; invoice_date: string; reason: string }
  texts: { sold_via: string; reverse_charge: string; footer: string; signatory: string; prices_note: string; original: string }
}

const paise = (n: number) => Math.round(n * 100)
const rupees = (p: number) => p / 100

/** Shares `tax` across tax lines by rate, in whole paise; the last takes the rounding. */
export function splitTax(tax: number, lines: { code: string; rate: number }[]): { code: TaxCode; rate: number; amount: number }[] {
  const valid = lines.filter((l) => ["CGST", "SGST", "UTGST", "IGST"].includes(l.code) && Number(l.rate) > 0)
  if (!valid.length || paise(tax) === 0) return []
  const total = valid.reduce((a, l) => a + Number(l.rate), 0)
  const p = paise(tax)
  const shares = valid.map((l) => Math.floor((p * Number(l.rate)) / total))
  shares[shares.length - 1] += p - shares.reduce((a, s) => a + s, 0)
  return valid.map((l, n) => ({ code: l.code as TaxCode, rate: Number(l.rate), amount: rupees(shares[n]) }))
}

export type PricedLine = { title: string; variant?: string | null; hsn?: string | null; quantity: number; total: number; tax_total: number; tax_lines: { code: string; rate: number }[] }

export function docLine(kind: DocLine["kind"], l: PricedLine): DocLine {
  const total = rupees(paise(Number(l.total)))
  const tax = rupees(paise(Number(l.tax_total)))
  return {
    kind,
    description: [clean(l.title, 120), l.variant && l.variant !== "Default" ? clean(l.variant, 60) : null].filter(Boolean).join(" · "),
    hsn: l.hsn ? clean(l.hsn, 8) : null,
    quantity: Number(l.quantity),
    taxable_value: rupees(paise(total) - paise(tax)),
    taxes: splitTax(tax, l.tax_lines),
    total,
  }
}

export function deliveryLine(l: Omit<PricedLine, "title" | "hsn" | "quantity">): DocLine | null {
  if (paise(Number(l.total)) <= 0) return null
  return docLine("delivery", { ...l, title: DELIVERY_LINE_TITLE, hsn: DELIVERY_SAC, quantity: 1 })
}

export function totalsOf(lines: DocLine[]): Totals {
  const sum = (f: (l: DocLine) => number) => rupees(lines.reduce((a, l) => a + paise(f(l)), 0))
  const tax = (code: TaxCode) => sum((l) => l.taxes.filter((t) => t.code === code).reduce((a, t) => a + t.amount, 0))
  const t = { taxable_value: sum((l) => l.taxable_value), cgst: tax("CGST"), sgst: tax("SGST"), utgst: tax("UTGST"), igst: tax("IGST"), total: sum((l) => l.total) }
  return { ...t, tax_total: rupees(paise(t.cgst) + paise(t.sgst) + paise(t.utgst) + paise(t.igst)) }
}

/** Plain, printable text: no control characters or markup, trimmed. Everything printed goes through this. */
export const clean = (v: unknown, max = 200): string =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)

export function textsFor(sellerName: string): DocumentContent["texts"] {
  return {
    sold_via: INVOICE_TEXT.sold_via(sellerName),
    reverse_charge: INVOICE_TEXT.reverse_charge,
    footer: INVOICE_TEXT.footer,
    signatory: INVOICE_TEXT.signatory(sellerName),
    prices_note: INVOICE_TEXT.prices_note,
    original: INVOICE_TEXT.original,
  }
}

/**
 * Credit note lines: the invoice's lines for the quantities credited (a
 * whole line by default; delivery only when asked). Amounts use cumulative
 * rounding against what earlier credit notes took (`before`: quantity
 * already credited per invoice line), so all credit notes for a line add up
 * exactly to the line, never a paisa more.
 */
export function creditLines(invoice: DocLine[], pick?: { line: number; quantity: number }[], includeDelivery = !pick, before: Record<number, number> = {}): DocLine[] {
  const out: DocLine[] = []
  invoice.forEach((l, n) => {
    const done = before[n] ?? 0
    const left = l.quantity - done
    const asked = l.kind === "delivery" ? (includeDelivery ? left : 0) : pick ? pick.find((p) => p.line === n)?.quantity ?? 0 : left
    if (asked <= 0) return
    if (asked > left) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Line ${n + 1}: only ${left} of ${l.quantity} left to credit.`)
    const share = (amount: number) => Math.round((paise(amount) * (done + asked)) / l.quantity) - Math.round((paise(amount) * done) / l.quantity)
    const taxes = l.taxes.map((t) => ({ ...t, amount: rupees(share(t.amount)) }))
    const taxable = rupees(share(l.taxable_value))
    out.push({ ...l, invoice_line: n, quantity: asked, taxable_value: taxable, taxes, total: rupees(paise(taxable) + taxes.reduce((a, t) => a + paise(t.amount), 0)) })
  })
  return out
}

/** Quantity already credited per invoice line, from earlier credit notes' lines. */
export function creditedBefore(notes: { lines: DocLine[] }[]): Record<number, number> {
  const out: Record<number, number> = {}
  for (const c of notes) for (const l of c.lines) if (typeof l.invoice_line === "number") out[l.invoice_line] = (out[l.invoice_line] ?? 0) + l.quantity
  return out
}
