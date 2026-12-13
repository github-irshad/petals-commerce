"use client"

import { useParams, useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Button, Field } from "@modules/ui"
import { addBatch, changeBatch } from "@lib/seller/batch-actions"
import type { Batch, ProductBatches } from "@lib/seller/batches"
import { Note, SelectField } from "./form-bits"

/*
 * Stock by batch (board #110, design canvas "Seller Centre · Batches"):
 * orders ship from the batch that expires first, and batches with less than
 * the minimum shelf life left are held back automatically.
 */

const fmtMonth = (m: string) => {
  const [y, mm] = m.split("-")
  return `${mm}/${y}`
}

function state(b: Batch, min: number): { label: string; note: string; tone: string } {
  if (b.status === "recalled") return { label: "Recalled", note: "Never shipped", tone: "text-error" }
  if (b.status === "expired") return { label: "Expired", note: "Past best before", tone: "text-error" }
  if (b.status === "off_sale") return { label: "Off sale", note: `Less than ${min} months left`, tone: "text-error" }
  if (b.quantity === 0) return { label: "Empty", note: "No units left", tone: "text-ink-muted" }
  if (b.ships_next) return { label: "Shipping now", note: "Expires first, so it goes first", tone: "text-success" }
  return { label: "Next in line", note: "Ships after the earlier batch", tone: "text-ink" }
}

/** Month picker as two selects would be heavy; a month input is supported everywhere we target. */
function MonthField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return <Field id={id} label={label} type="month" value={value} onChange={(e) => onChange(e.target.value)} />
}

function QuantityCell({ productId, b, onDone }: { productId: string; b: Batch; onDone: (d: ProductBatches) => void }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [text, setText] = useState(String(b.quantity))
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const locked = b.status === "recalled" || b.status === "expired"
  const save = () => {
    const n = Number(text)
    if (text.trim() === String(b.quantity)) return
    start(async () => {
      const r = await changeBatch({ productId, batchId: b.id, quantity: n })
      if (r.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
      if (!r.ok || !r.data) {
        setMsg(r.message ?? "Couldn't save.")
        setText(String(b.quantity))
        return
      }
      setMsg("Saved")
      onDone(r.data)
    })
  }
  return (
    <span className="flex flex-col gap-0.5">
      <input
        aria-label={`Units left in batch ${b.batch_number}`}
        inputMode="numeric"
        value={text}
        disabled={locked || pending}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="h-10 w-20 rounded-[2px] border border-line-strong bg-surface-0 px-2.5 text-[14px] tabular-nums disabled:bg-surface-200 disabled:text-ink-muted"
      />
      {msg && <span className={`text-[12px] ${msg === "Saved" ? "text-success" : "text-error"}`}>{msg}</span>}
    </span>
  )
}

export function BatchesView({ initial }: { initial: ProductBatches }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [data, setData] = useState(initial)
  const [variantId, setVariantId] = useState(initial.variants[0]?.id ?? "")
  const [form, setForm] = useState({ batch_number: "", made_on: "", best_before: "", quantity: "" })
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const min = data.min_shelf_life_months
  const total = data.variants.reduce((n, v) => n + v.batches.filter((b) => b.status === "live" || b.status === "off_sale").reduce((m, b) => m + b.quantity, 0), 0)
  const onSale = data.variants.reduce((n, v) => n + v.on_sale, 0)
  const held = data.variants.reduce((n, v) => n + v.held_back, 0)

  const submit = () =>
    start(async () => {
      setError(null)
      if (!form.batch_number.trim() || !form.made_on || !form.best_before || !/^\d+$/.test(form.quantity)) {
        setError("Fill in the batch number, made and best-before months, and the quantity.")
        return
      }
      const r = await addBatch({ productId: data.product.id, variantId, ...form, quantity: Number(form.quantity) })
      if (r.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
      if (!r.ok || !r.data) return setError(r.message ?? "Couldn't add the batch.")
      setData(r.data)
      setForm({ batch_number: "", made_on: "", best_before: "", quantity: "" })
    })

  const recall = (b: Batch) =>
    start(async () => {
      if (!window.confirm(`Recall batch ${b.batch_number}? Its ${b.quantity} units will never ship. This can't be undone.`)) return
      const r = await changeBatch({ productId: data.product.id, batchId: b.id, recall: true })
      if (r.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
      if (!r.ok || !r.data) return setError(r.message ?? "Couldn't recall the batch.")
      setData(r.data)
    })

  const kpis = [
    { label: "Total stock", value: total, note: `Across ${data.variants.reduce((n, v) => n + v.batches.length, 0)} batches` },
    { label: "On sale", value: onSale, note: "What shoppers can buy" },
    { label: "Held back", value: held, note: `Under ${min} months left`, warn: held > 0 },
  ]

  return (
    <div className="flex max-w-[1040px] flex-col gap-5">
      <LocalizedClientLink href="/seller/products" className="inline-flex min-h-10 items-center gap-1.5 self-start text-[12px] font-semibold uppercase tracking-[0.12em]">
        ← Products
      </LocalizedClientLink>
      <div className="flex flex-col gap-1.5">
        <p className="text-label uppercase text-ink-muted">Stock by batch</p>
        <h1 className="font-display text-display-l-phone sm:text-display-l">{data.product.title}</h1>
        <p className="text-body-s text-ink-muted">Skin and hair care is counted batch by batch. Orders ship from the batch that expires first.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {kpis.map((k) => (
          <div key={k.label} className="flex flex-col gap-1.5 border border-line bg-surface-0 p-[18px]">
            <span className="text-[12px] leading-[18px] text-ink-muted">{k.label}</span>
            <span className={`text-[32px] font-medium leading-9 tabular-nums ${k.warn ? "text-error" : ""}`}>{k.value}</span>
            <span className="text-[12px] leading-[18px] text-ink-muted">{k.note}</span>
          </div>
        ))}
      </div>

      {data.variants.map((v) => (
        <section key={v.id} aria-label={`Batches for ${v.title}`} className="flex flex-col gap-2">
          {data.variants.length > 1 && <h2 className="text-label uppercase">{v.title}</h2>}
          {v.batches.length === 0 ? (
            <p className="border border-line bg-surface-0 px-4 py-4 text-body-s text-ink-muted">No batches yet. Add the first one below; shoppers can buy it once it has stock.</p>
          ) : (
            <div role="table" aria-label={`Batches for ${v.title}`} className="overflow-x-auto border border-line bg-surface-0 text-[14px]">
              <div role="row" className="grid min-w-[760px] grid-cols-[1fr_0.8fr_0.9fr_1fr_100px_1.4fr_90px] gap-3 border-b border-ink px-4 py-2.5">
                {["Batch", "Made", "Best before", "Shelf life left", "Units", "Status", ""].map((h) => (
                  <span key={h} role="columnheader" className="text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink-muted">
                    {h}
                  </span>
                ))}
              </div>
              {v.batches.map((b) => {
                const s = state(b, min)
                return (
                  <div key={b.id} role="row" className="grid min-w-[760px] grid-cols-[1fr_0.8fr_0.9fr_1fr_100px_1.4fr_90px] items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
                    <span role="cell" className="font-medium">{b.batch_number}</span>
                    <span role="cell">{fmtMonth(b.made_on)}</span>
                    <span role="cell">{fmtMonth(b.best_before)}</span>
                    <span role="cell" className={b.months_left < min ? "text-error" : ""}>{b.months_left} months</span>
                    <span role="cell">
                      <QuantityCell productId={data.product.id} b={b} onDone={setData} />
                    </span>
                    <span role="cell" className="flex flex-col">
                      <span className={`font-semibold ${s.tone}`}>{s.label}</span>
                      <span className="text-[12px] text-ink-muted">{s.note}</span>
                    </span>
                    <span role="cell" className="justify-self-end">
                      {b.status !== "recalled" && b.status !== "expired" && (
                        <button type="button" disabled={pending} onClick={() => recall(b)} className="min-h-10 text-[11px] font-semibold uppercase tracking-[0.12em] underline-offset-2 hover:underline">
                          Recall
                        </button>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      ))}

      <section aria-labelledby="new-batch" className="flex flex-col gap-4 border border-line bg-surface-0 p-4 sm:p-6">
        <h2 id="new-batch" className="text-label uppercase">
          Add a new batch
        </h2>
        {error && <Note tone="alert">{error}</Note>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {data.variants.length > 1 && (
            <SelectField label="Variant" value={variantId} onChange={(e) => setVariantId(e.target.value)} options={data.variants.map((v) => [v.id, v.title])} placeholder="Choose" />
          )}
          <Field id="nb" label="Batch number" placeholder="As printed on the pack" maxLength={40} value={form.batch_number} onChange={(e) => setForm({ ...form, batch_number: e.target.value })} />
          <MonthField id="nm" label="Made" value={form.made_on} onChange={(v) => setForm({ ...form, made_on: v })} />
          <MonthField id="ne" label="Best before" value={form.best_before} onChange={(v) => setForm({ ...form, best_before: v })} />
          <Field id="nq" label="Quantity" inputMode="numeric" placeholder="Units" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
        </div>
        <div className="flex justify-end">
          <Button type="button" disabled={pending || !variantId} onClick={submit}>
            {pending ? "Adding…" : "Add batch"}
          </Button>
        </div>
      </section>
      <p className="text-body-s text-ink-muted">
        A batch with less than {min} months left comes off sale by itself. When you pack an order, use the batch that&apos;s shipping now; its number goes on the invoice once orders open.
      </p>
    </div>
  )
}
