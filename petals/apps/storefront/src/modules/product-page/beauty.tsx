import type { ProductExtras } from "@lib/data/shop"
import { Icon } from "@modules/ui"

/*
 * Skin and hair care parts of the product page (board #151, design
 * canvas "Skin-care product"): key facts under the title, and the
 * "Lab tested" block with the report's key results and the PDF.
 */

type Declaration = NonNullable<ProductExtras["declaration"]>
type Attr = { code: string; label: string; value: unknown }

const fmtDate = (d: string) => {
  const t = Date.parse(d)
  return Number.isNaN(t) ? d : new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
}

/**
 * Unit sale price (Legal Metrology rule 6(1)): per g or ml below 1 kg/l,
 * per kg or l above; per piece for counted packs. Null when the pack is
 * exactly one unit (the price already is the unit price).
 */
export function unitPrice(price: number | null, q: Declaration["net_quantity"] | undefined): string | null {
  if (price === null || !q || !(q.value > 0)) return null
  const fmt = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const base: Record<string, [number, string, string]> = { g: [1, "g", "kg"], kg: [1000, "g", "kg"], ml: [1, "ml", "l"], l: [1000, "ml", "l"] }
  const b = base[q.unit]
  if (b) {
    const small = q.value * b[0] // in g or ml
    if (small === 1000) return null
    return small < 1000 ? `${fmt(price / small)} per ${b[1]}` : `${fmt((price / small) * 1000)} per ${b[2]}`
  }
  if (["piece", "pair", "set"].includes(q.unit) && q.value > 1) return `${fmt(price / q.value)} per ${q.unit}`
  return null
}

export function KeyFacts({ extras, attributes }: { extras: ProductExtras; attributes: Attr[] }) {
  const type = attributes.find((a) => a.code === "skin_type" || a.code === "hair_type")
  const q = extras.declaration?.net_quantity
  const facts = [
    type && { k: type.label, v: Array.isArray(type.value) ? type.value.join(", ") : String(type.value) },
    q && { k: "Net quantity", v: `${q.value} ${q.unit}` },
    extras.best_before && { k: "Best before", v: extras.best_before },
    extras.lab_report && { k: "Lab report", v: `Available, batch ${extras.lab_report.batch_no}` },
  ].filter(Boolean) as { k: string; v: string }[]
  if (!facts.length) return null
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-line py-4">
      {facts.map((f) => (
        <div key={f.k} className="flex flex-col gap-0.5">
          <dt className="text-label uppercase text-ink-muted">{f.k}</dt>
          <dd className="text-body-s">{f.v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function LabBlock({ report, reportHref }: { report: NonNullable<ProductExtras["lab_report"]>; reportHref: string }) {
  return (
    <section aria-labelledby="lab-h" className="flex flex-col gap-4 border border-ink p-5">
      <div className="flex items-start gap-3">
        <Icon name="flask" size={24} className="shrink-0" />
        <div className="flex flex-col gap-1">
          <h2 id="lab-h" className="text-label uppercase">
            Lab tested
          </h2>
          <p className="text-body-s text-ink-muted">
            Tested by {report.lab_name} (NABL accredited, {report.nabl_certificate_no}) · Report dated {fmtDate(report.report_date)} · Batch {report.batch_no}
          </p>
        </div>
      </div>
      {report.results.length > 0 && (
        <dl className="flex flex-col border-t border-line">
          {report.results.map((r, i) => (
            <div key={i} className="flex justify-between gap-4 border-b border-line py-2.5 text-body-s">
              <dt>{r.test}</dt>
              <dd className="max-w-[50%] shrink-0 text-right tabular-nums">{r.result}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <a href={reportHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-body-s font-medium underline underline-offset-2">
          View full report (PDF)
        </a>
        <p className="text-[12px] leading-[18px] text-ink-muted">Check the batch no. on your pack</p>
      </div>
    </section>
  )
}
