import type { FeeDocumentInput } from "../../modules/payout/service"
import { FEE_GST_PERCENT } from "../fees"
import { gstStateLabel, stateFromGstin } from "../indian-ids"
import { docLine, totalsOf, type DocumentContent, type Party } from "../invoicing/content"
import { INVOICE_TEXT } from "../invoicing/format"

/*
 * Our GST invoice to a seller for the month's fees (#123): pure, no
 * database. The amounts are the ledger's own, so the invoice, the payout
 * statement and the payout always agree.
 */

/** SAC of our service to sellers (other support services). Placeholder until the CA confirms it (#126). */
export const FEE_SAC = "998599"

const paise = (n: number) => Math.round(n * 100)
const rupees = (p: number) => p / 100

/** We, as the supplier. `address` in lines. */
export type FeeSupplier = { gstin: string; name: string; address: string[] }
export type FeeBuyer = { id: string; name: string; trade_name: string; address: string[]; state: string; gstin_encrypted: string | null }
/** ₹, all positive. */
export type FeeSums = { commission: number; fixed_fee: number; gst: number }

/** Our details from the environment, or null while the business has no GST registration: no invoice can be issued then. */
export function feeSupplier(env: NodeJS.ProcessEnv = process.env): FeeSupplier | null {
  const gstin = (env.PLATFORM_GSTIN ?? "").trim().toUpperCase()
  const name = (env.PLATFORM_LEGAL_NAME ?? "").trim()
  const address = (env.PLATFORM_ADDRESS ?? "").split("|").map((l) => l.trim()).filter(Boolean)
  return gstin && stateFromGstin(gstin) && name && address.length ? { gstin, name, address } : null
}

export const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })

type Head = { month: string; created_by?: string | null; idempotency_key: string; against?: { id: string; number: string; date: string; reason: string } }

export function feeDocument(us: FeeSupplier, seller: FeeBuyer, sums: FeeSums, head: Head): FeeDocumentInput {
  const ourState = stateFromGstin(us.gstin)
  const taxLines = ourState === seller.state ? [{ code: "CGST", rate: FEE_GST_PERCENT / 2 }, { code: "SGST", rate: FEE_GST_PERCENT / 2 }] : [{ code: "IGST", rate: FEE_GST_PERCENT }]
  const [commission, fixed, gst] = [paise(sums.commission), paise(sums.fixed_fee), paise(sums.gst)]
  // The ledger rounds GST per order; its sum is shared between the lines so the invoice adds up to it exactly.
  const commissionGst = commission + fixed ? Math.round((gst * commission) / (commission + fixed)) : 0
  const line = (title: string, net: number, tax: number) => docLine("item", { title, hsn: FEE_SAC, quantity: 1, total: rupees(net + tax), tax_total: rupees(tax), tax_lines: taxLines })
  const lines = [
    ...(commission ? [line("Commission on sales", commission, commissionGst)] : []),
    ...(fixed ? [line("Fixed fee per package", fixed, gst - commissionGst)] : []),
  ]
  const totals = totalsOf(lines)
  const party = (p: { name: string; address: string[]; state: string }, company: string | null, gstin: string | null): Party => ({ name: p.name, company, gstin, address: p.address, state: p.state, state_label: gstStateLabel(p.state) })
  const type = head.against ? "credit_note" : "invoice"
  return {
    type,
    seller_id: seller.id,
    month: head.month,
    invoice_id: head.against?.id ?? null,
    taxable_value: totals.taxable_value,
    tax_total: totals.tax_total,
    total: totals.total,
    buyer_gstin_encrypted: seller.gstin_encrypted,
    created_by: head.created_by ?? null,
    idempotency_key: head.idempotency_key,
    content: (n): DocumentContent => ({
      version: 1,
      type,
      title: head.against ? INVOICE_TEXT.credit_note_title : INVOICE_TEXT.invoice_title,
      ...n,
      order_number: null,
      supplier: { ...party({ ...us, state: ourState }, null, us.gstin), trade_name: INVOICE_TEXT.marketplace, gstin_encrypted: null },
      buyer: party(seller, seller.trade_name !== seller.name ? seller.trade_name : null, null),
      ship_to: null,
      place_of_supply: gstStateLabel(seller.state),
      lines,
      totals,
      ...(head.against ? { against: { invoice_number: head.against.number, invoice_date: head.against.date, reason: head.against.reason } } : {}),
      texts: {
        sold_via: `${INVOICE_TEXT.marketplace} seller fees, ${monthLabel(head.month)}`,
        reverse_charge: INVOICE_TEXT.reverse_charge,
        footer: INVOICE_TEXT.footer,
        signatory: INVOICE_TEXT.signatory(us.name),
        prices_note: INVOICE_TEXT.prices_note,
        original: INVOICE_TEXT.original,
      },
    }),
  }
}
