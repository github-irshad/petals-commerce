import { totalsOf, type DocLine, type DocumentContent } from "../invoicing/content"

/*
 * GSTR-1 for one seller and month (#124): pure, no database, so it is unit
 * tested. Built only from issued invoices and credit notes, which are
 * frozen, so a past month always gives the same figures. All sums are in
 * whole paise. The rules in GSTR1_RULES wait for the CA review (#126).
 */

export const GSTR1_RULES = {
  /** Table 5: inter-state invoices to buyers without a GSTIN above this value (₹1 lakh since August 2024). */
  b2cl_above: 100_000,
  /** Unit code for goods and for services (SAC 99...), which have no quantity. */
  goods_uqc: "NOS-NUMBERS",
  service_uqc: "NA",
}

export type Gstr1Invoice = { id: string; number: string; date: string; sequence: number; total: number; content: DocumentContent }
export type Gstr1Note = Gstr1Invoice & {
  /** The invoice it corrects decides the table it belongs to. */
  invoice_total: number
}

export type Tax = { taxable_value: number; igst: number; cgst: number; sgst: number }
export type B2bRow = Tax & { gstin: string; name: string; number: string; date: string; value: number; place_of_supply: string; rate: number }
export type B2clRow = Tax & { number: string; date: string; value: number; place_of_supply: string; rate: number }
export type B2csRow = Tax & { place_of_supply: string; rate: number }
export type NilRow = { supply: "inter" | "intra"; registered: boolean; value: number }
export type HsnRow = Tax & { hsn: string; uqc: string; quantity: number; value: number; rate: number }
export type DocsRow = { nature: string; from: string; to: string; total: number; cancelled: number }
export type LineRow = Tax & {
  type: "Invoice" | "Credit note"
  number: string
  date: string
  against: string
  order_number: string
  buyer_gstin: string
  buyer_name: string
  place_of_supply: string
  description: string
  hsn: string
  quantity: number
  rate: number
  total: number
}
export type Check = { name: "b2b" | "b2c"; tables: Tax; hsn: Tax; ok: boolean }

export type Gstr1 = {
  month: string
  lines: LineRow[]
  /** Table 4A. */
  b2b: B2bRow[]
  /** Table 5. */
  b2cl: B2clRow[]
  /** Table 7, net of credit notes. */
  b2cs: B2csRow[]
  /** Table 8: lines with no GST. */
  nil: NilRow[]
  /** Table 9B: credit notes to buyers with a GSTIN, and against table 5 invoices. */
  cdnr: B2bRow[]
  cdnur: B2clRow[]
  /** Table 12, split in two as asked since May 2025. */
  hsn_b2b: HsnRow[]
  hsn_b2c: HsnRow[]
  /** Table 13. */
  docs: DocsRow[]
  /** Table 14(a): everything here is sold through the marketplace, which collects TCS. */
  eco: Tax
  totals: Tax & { invoices: number; credit_notes: number }
  checks: Check[]
  /** Lines with no HSN code: the return can't be filed until the product has one. */
  missing_hsn: number
}

const paise = (n: number) => Math.round(Number(n) * 100)
const KEYS = ["taxable_value", "igst", "cgst", "sgst"] as const
const zero = (): Tax => ({ taxable_value: 0, igst: 0, cgst: 0, sgst: 0 })

/** Adds b to a (or takes it away), in paise. */
function add<T extends Tax>(a: T, b: Tax, sign: 1 | -1 = 1): T {
  for (const k of KEYS) a[k] = (paise(a[k]) + sign * paise(b[k])) / 100
  return a
}
const addMoney = (a: number, b: number, sign: 1 | -1 = 1) => (paise(a) + sign * paise(b)) / 100
const rateOf = (l: DocLine) => Math.round(l.taxes.reduce((a, t) => a + Number(t.rate), 0) * 1000) / 1000

function taxOf(lines: DocLine[]): Tax {
  const t = totalsOf(lines)
  // UTGST goes in the same column as SGST.
  return { taxable_value: t.taxable_value, igst: t.igst, cgst: t.cgst, sgst: addMoney(t.sgst, t.utgst) }
}

/** One group per key, in the order first seen. */
function into<K extends string, V>(map: Map<K, V>, key: K, make: () => V): V {
  const found = map.get(key)
  if (found) return found
  const made = make()
  map.set(key, made)
  return made
}

function byRate(lines: DocLine[]): [rate: number, tax: Tax][] {
  const groups = new Map<string, DocLine[]>()
  for (const l of lines) if (rateOf(l) > 0) into(groups, String(rateOf(l)), () => [] as DocLine[]).push(l)
  return Array.from(groups, ([rate, ls]): [number, Tax] => [Number(rate), taxOf(ls)]).sort((a, b) => a[0] - b[0])
}

const isService = (hsn: string) => hsn.startsWith("99")

export function buildGstr1(month: string, invoices: Gstr1Invoice[], notes: Gstr1Note[]): Gstr1 {
  const out: Gstr1 = {
    month,
    lines: [],
    b2b: [],
    b2cl: [],
    b2cs: [],
    nil: [],
    cdnr: [],
    cdnur: [],
    hsn_b2b: [],
    hsn_b2c: [],
    docs: [],
    eco: zero(),
    totals: { ...zero(), invoices: invoices.length, credit_notes: notes.length },
    checks: [],
    missing_hsn: 0,
  }
  const b2cs = new Map<string, B2csRow>()
  const nil = new Map<string, NilRow>()
  const hsn = { b2b: new Map<string, HsnRow>(), b2c: new Map<string, HsnRow>() }
  const nilTotal = { b2b: 0, b2c: 0 }

  const read = (doc: Gstr1Invoice, note: Gstr1Note | null) => {
    const c = doc.content
    const sign = note ? -1 : 1
    const gstin = c.buyer.gstin
    const side = gstin ? "b2b" : "b2c"
    const inter = c.supplier.state_label !== c.place_of_supply
    const large = !gstin && inter && (note ? note.invoice_total : doc.total) > GSTR1_RULES.b2cl_above
    const head = { number: doc.number, date: doc.date, value: doc.total, place_of_supply: c.place_of_supply }

    for (const [rate, tax] of byRate(c.lines)) {
      if (gstin) (note ? out.cdnr : out.b2b).push({ gstin, name: c.buyer.company || c.buyer.name, ...head, rate, ...tax })
      else if (large) (note ? out.cdnur : out.b2cl).push({ ...head, rate, ...tax })
      else add(into(b2cs, `${c.place_of_supply}|${rate}`, () => ({ place_of_supply: c.place_of_supply, rate, ...zero() })), tax, sign)
    }

    for (const l of c.lines) {
      const rate = rateOf(l)
      const tax = taxOf([l])
      const code = l.hsn ?? ""
      if (!code) out.missing_hsn++
      if (rate === 0) {
        const supply = inter ? "inter" : "intra"
        const row = into(nil, `${supply}|${side}`, (): NilRow => ({ supply, registered: !!gstin, value: 0 }))
        row.value = addMoney(row.value, l.taxable_value, sign)
        nilTotal[side] = addMoney(nilTotal[side], l.taxable_value, sign)
      }
      const h = into(hsn[side], `${code}|${rate}`, (): HsnRow => ({ hsn: code, uqc: isService(code) ? GSTR1_RULES.service_uqc : GSTR1_RULES.goods_uqc, quantity: 0, value: 0, rate, ...zero() }))
      add(h, tax, sign)
      h.value = addMoney(h.value, l.total, sign)
      if (!isService(code)) h.quantity += sign * l.quantity
      add(out.eco, tax, sign)
      add(out.totals, tax, sign)
      const signed = add(zero(), tax, sign)
      out.lines.push({
        type: note ? "Credit note" : "Invoice",
        number: doc.number,
        date: doc.date,
        against: c.against?.invoice_number ?? "",
        order_number: c.order_number ?? "",
        buyer_gstin: gstin ?? "",
        // A shopper's name isn't needed for the return, so it stays off the report.
        buyer_name: gstin ? c.buyer.company || c.buyer.name : "",
        place_of_supply: c.place_of_supply,
        description: l.description,
        hsn: code,
        quantity: sign * l.quantity,
        rate,
        ...signed,
        total: addMoney(0, l.total, sign),
      })
    }
  }
  for (const i of invoices) read(i, null)
  for (const n of notes) read(n, n)

  const byPlace = <T extends { place_of_supply: string; rate: number }>(a: T, b: T) => a.place_of_supply.localeCompare(b.place_of_supply) || a.rate - b.rate
  const byHsn = (a: HsnRow, b: HsnRow) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate
  out.b2cs = Array.from(b2cs.values()).sort(byPlace)
  out.nil = Array.from(nil.values())
  out.hsn_b2b = Array.from(hsn.b2b.values()).sort(byHsn)
  out.hsn_b2c = Array.from(hsn.b2c.values()).sort(byHsn)
  out.docs = [docsRow("Invoices for outward supply", invoices), docsRow("Credit Note", notes)].filter((d): d is DocsRow => !!d)

  // Table 12 must equal the other tables, or the portal refuses the return.
  const sum = (plus: Tax[], minus: Tax[], untaxed: number) => {
    const t = zero()
    for (const r of plus) add(t, r)
    for (const r of minus) add(t, r, -1)
    t.taxable_value = addMoney(t.taxable_value, untaxed)
    return t
  }
  const check = (name: Check["name"], tables: Tax, rows: HsnRow[]): Check => {
    const h = sum(rows, [], 0)
    return { name, tables, hsn: h, ok: KEYS.every((k) => paise(tables[k]) === paise(h[k])) }
  }
  out.checks = [check("b2b", sum(out.b2b, out.cdnr, nilTotal.b2b), out.hsn_b2b), check("b2c", sum([...out.b2cl, ...out.b2cs], out.cdnur, nilTotal.b2c), out.hsn_b2c)]
  return out
}

/** Table 13. Each series has no gaps and a number is never cancelled (corrections are credit notes). */
function docsRow(nature: string, docs: Gstr1Invoice[]): DocsRow | null {
  if (!docs.length) return null
  const sorted = [...docs].sort((a, b) => a.sequence - b.sequence)
  const from = sorted[0]
  const to = sorted[sorted.length - 1]
  return { nature, from: from.number, to: to.number, total: to.sequence - from.sequence + 1, cancelled: 0 }
}
