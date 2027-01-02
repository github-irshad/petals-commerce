"use client"

import { useParams, useRouter } from "next/navigation"
import { ReactNode, useEffect, useMemo, useState } from "react"
import { Button, Field } from "@modules/ui"
import { createProductDraft, type NewProduct } from "@lib/seller/add-product"
import { PACKAGE_FIELDS, PACKAGE_LABEL, readPackage, type PackageText } from "@lib/seller/package-size"
import { previewFees, type FeePreview } from "@lib/seller/fees"
import { moveProduct } from "@lib/seller/product-actions"
import type { Catalogue, CatalogueAttribute, CatalogueCategory } from "@lib/seller/catalogue"
import { Chips, FormFeedback, Note, SelectField } from "./form-bits"
import { HelpTip } from "./help"
import type { HelpTipText } from "@lib/seller/help"

/*
 * Add a product (board #109, design canvas "Seller Centre · Add product").
 * Every field after the category comes from that category's attribute set:
 * variant axes (size, colour, volume) become the variant table, the other
 * attributes become "Details", and skin and hair care add the lab report.
 * Nothing about a category is hard-coded here.
 */

export type Prefill = {
  legal_name: string
  address: string
  care: { name: string; phone: string; email: string; address: string }
}

const UNITS: [string, string][] = [
  ["piece", "piece"],
  ["pair", "pair"],
  ["set", "set"],
  ["g", "g"],
  ["kg", "kg"],
  ["ml", "ml"],
  ["l", "l"],
  ["m", "m"],
  ["cm", "cm"],
]
const MAX_PHOTOS = 10
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"]

type Row = { values: string[]; sku: string; price: string; mrp: string; stock: string; size: PackageText }
const NO_SIZE: PackageText = { weight: "", length: "", width: "", height: "" }
// A new variant starts with the last one's package size: sizes and colours usually pack the same.
const emptyRow = (axes: number, size = NO_SIZE): Row => ({ values: Array(axes).fill(""), sku: "", price: "", mrp: "", stock: "", size })
const int = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN)

const money = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n)

/** "You get" for the typed prices (#120), asked from the server once typing settles; the fees live there. */
function useYouGet(categoryId: string, prices: number[]) {
  const [seen, setSeen] = useState<{ category: string; byPrice: Record<number, FeePreview>; failed: boolean }>({ category: "", byPrice: {}, failed: false })
  const wanted = Array.from(new Set(prices.filter((p) => p >= 1 && p <= 10_000_000))).sort((a, b) => a - b).join(",")
  useEffect(() => {
    if (!categoryId || !wanted) return
    let stale = false
    const timer = setTimeout(async () => {
      const rows = await previewFees(categoryId, wanted.split(",").map(Number)).catch(() => null)
      if (stale) return
      setSeen({ category: categoryId, byPrice: Object.fromEntries((rows ?? []).map((r) => [r.price, r])), failed: !rows })
    }, 400)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [categoryId, wanted])
  return (price: number) => (seen.category === categoryId ? { preview: seen.byPrice[price], failed: seen.failed } : { preview: undefined, failed: false })
}

function Section({ n, title, children, help }: { n: number; title: string; help?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border border-line bg-surface-0 p-4 sm:p-6" aria-labelledby={`sec-${n}`}>
      <div className="flex flex-col gap-1">
        <h2 id={`sec-${n}`} className="text-label uppercase">
          {n} · {title}
        </h2>
        {help && <p className="text-body-s text-ink-muted">{help}</p>}
      </div>
      {children}
    </section>
  )
}

function TextArea({ id, label, value, onChange, max, rows = 4, error, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; max: number; rows?: number; error?: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label uppercase text-ink-muted">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        maxLength={max}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`rounded-sm border bg-surface-0 px-4 py-3 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${error ? "border-error" : "border-line-strong"}`}
      />
      {error ? <p className="text-body-s text-error">{error}</p> : hint && <p className="text-body-s text-ink-muted">{hint}</p>}
    </div>
  )
}

function YouGet({ price, preview, failed }: { price: number; preview?: FeePreview; failed: boolean }) {
  if (!(price >= 1)) return null
  return (
    <p className="col-span-full text-body-s" aria-live="polite">
      {preview ? (
        <>
          <strong className="font-semibold tabular-nums">You get {money(preview.you_get)}</strong> <span className="text-ink-muted">after {money(preview.fees)} in fees, GST on them included.</span>
        </>
      ) : (
        <span className="text-ink-muted">{failed ? "Couldn't work out what you get just now. You can still save the product." : "Working out what you get…"}</span>
      )}
    </p>
  )
}

/** One input for a category attribute, by its type. */
function AttributeInput({ a, value, onChange, error }: { a: CatalogueAttribute; value: unknown; onChange: (v: unknown) => void; error?: string }) {
  const id = `attr-${a.code}`
  const label = `${a.label}${a.unit ? ` (${a.unit})` : ""}${a.is_required ? "" : " (optional)"}`
  if (a.type === "select") {
    return <SelectField id={id} label={label} error={error} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} options={(a.options ?? []).map((o) => [o, o])} />
  }
  if (a.type === "multi_select") {
    return <Chips id={id} legend={label} multiple error={error} options={(a.options ?? []).map((o) => [o, o])} value={(value as string[]) ?? []} onChange={onChange} />
  }
  if (a.type === "boolean") {
    return (
      <label className="flex min-h-11 items-center gap-2.5 text-body">
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-ink" />
        {a.label}
      </label>
    )
  }
  return <Field id={id} label={label} error={error} inputMode={a.type === "number" ? "decimal" : undefined} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} maxLength={500} />
}

export function AddProductForm({ catalogue, prefill, tips = {} }: { catalogue: Catalogue; prefill: Prefill; tips?: Record<string, HelpTipText> }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const categories = useMemo(() => catalogue.categories.filter((c) => c.attribute_set), [catalogue])
  const [catId, setCatId] = useState<string>("")
  const cat: CatalogueCategory | undefined = categories.find((c) => c.id === catId)
  const set = cat?.attribute_set
  const axes = (set?.attributes ?? []).filter((a) => a.is_variant_axis)
  const details = (set?.attributes ?? []).filter((a) => !a.is_variant_axis)
  const beauty = !!set?.requires_lab_report
  // Skin and hair care: stock is added batch by batch after saving (#110).
  const byBatch = !!set?.tracks_batches

  const [basics, setBasics] = useState({ title: "", brand: "", hs_code: "", description: "", pick_note: "" })
  const [usedAxes, setUsedAxes] = useState<string[]>([])
  const [rows, setRows] = useState<Row[]>([emptyRow(1)])
  const [attrs, setAttrs] = useState<Record<string, unknown>>({})
  const [legal, setLegal] = useState({
    generic_name: "",
    maker_name: prefill.legal_name,
    maker_address: prefill.address,
    country: "IN",
    importer_name: "",
    importer_address: "",
    qty_value: "1",
    qty_unit: "piece",
    care_name: prefill.care.name,
    care_phone: prefill.care.phone,
    care_email: prefill.care.email,
    care_address: prefill.care.address,
    warranty: "",
    warranty_text: "",
  })
  const [lab, setLab] = useState({ lab_name: "", nabl_certificate_no: "", report_date: "", batch_no: "" })
  const [labFile, setLabFile] = useState<File | null>(null)
  const [labResults, setLabResults] = useState<{ test: string; result: string }[]>([{ test: "", result: "" }])
  const [photos, setPhotos] = useState<File[]>([])
  // After the first save attempt, errors update as the seller fixes fields.
  const [attempt, setAttempt] = useState<boolean | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState<"draft" | "send" | null>(null)
  const [progress, setProgress] = useState<string | null>(null)

  const youGet = useYouGet(catId, rows.map((r) => int(r.price)))

  const pickCategory = (id: string) => {
    const c = categories.find((x) => x.id === id)
    const first = (c?.attribute_set?.attributes ?? []).filter((a) => a.is_variant_axis).slice(0, 1).map((a) => a.label)
    setCatId(id)
    setUsedAxes(first)
    setRows([emptyRow(Math.max(1, first.length))])
    setAttrs({})
    setLegal((l) => ({ ...l, qty_unit: c?.attribute_set?.requires_lab_report ? "ml" : "piece", generic_name: l.generic_name || c?.name || "" }))
  }
  const chooseAxes = (picked: string[]) => {
    if (!picked.length) return
    const ordered = axes.map((a) => a.label).filter((l) => picked.includes(l))
    setRows(rows.map((r) => ({ ...r, values: ordered.map((l) => r.values[usedAxes.indexOf(l)] ?? "") })))
    setUsedAxes(ordered)
  }
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const validate = (sending: boolean) => {
    const e: Record<string, string> = {}
    if (!catId) e["cat"] = "Choose a category."
    if (!basics.title.trim()) e["p-title"] = "Enter the product name."
    if (basics.hs_code && !/^\d{4}(\d{2}){0,2}$/.test(basics.hs_code.trim())) e["p-hsn"] = "Enter a 4, 6 or 8 digit HSN code."
    const seen = new Set<string>()
    rows.forEach((r, i) => {
      if (r.values.some((v) => !v.trim())) e[`v-${i}-0`] = `Fill in ${usedAxes.join(" and ").toLowerCase()} for variant ${i + 1}.`
      const key = r.values.map((v) => v.trim().toLowerCase()).join("|")
      if (seen.has(key)) e[`v-${i}-0`] = `Variant ${i + 1} repeats another one.`
      seen.add(key)
      const price = int(r.price)
      const mrp = int(r.mrp)
      if (!(price >= 1)) e[`v-${i}-price`] = `Enter the selling price for variant ${i + 1} in whole rupees.`
      if (!(mrp >= 1)) e[`v-${i}-mrp`] = `Enter the MRP for variant ${i + 1}.`
      else if (price > mrp) e[`v-${i}-price`] = `Variant ${i + 1}: the selling price can't be above the MRP.`
      if (!byBatch && !(int(r.stock) >= 0)) e[`v-${i}-stock`] = `Enter the stock for variant ${i + 1}.`
      const size = readPackage(r.size, sending).errors
      for (const k of PACKAGE_FIELDS) if (size[k]) e[`v-${i}-${k}`] = `Variant ${i + 1}: ${size[k]}`
    })
    if (sending) {
      for (const a of details) {
        const v = attrs[a.code]
        if (a.is_required && (v === undefined || v === "" || (Array.isArray(v) && !v.length))) e[`attr-${a.code}`] = `Add the ${a.label.toLowerCase()}.`
      }
      if (!legal.generic_name.trim()) e["l-generic"] = "Enter the common name, e.g. Cotton kurta."
      if (!legal.maker_name.trim() || !legal.maker_address.trim()) e["l-maker"] = "Enter the manufacturer's or packer's name and address."
      if (legal.country !== "IN" && (!legal.importer_name.trim() || !legal.importer_address.trim())) e["l-importer"] = "Made outside India: enter the importer's name and address."
      if (!(Number(legal.qty_value) > 0)) e["l-qty"] = "Enter the net quantity."
      if (!legal.care_name.trim() || !legal.care_phone.trim() || !legal.care_email.trim() || !legal.care_address.trim()) e["l-care"] = "Fill in customer care name, phone, email and address."
      if (!legal.warranty) e["l-warranty"] = "Say whether the product has a warranty."
      else if (legal.warranty === "yes" && !legal.warranty_text.trim()) e["l-warranty-text"] = "Enter what the warranty covers and for how long."
      if (beauty && (!lab.lab_name.trim() || !lab.nabl_certificate_no.trim() || !lab.report_date || !lab.batch_no.trim() || !labFile)) e["lab"] = "Skin and hair care need the lab report details and its PDF."
      if (!photos.length) e["photos"] = "Add at least one photo. Five are best."
    }
    return e
  }

  const save = async (sending: boolean) => {
    const e = validate(sending)
    setAttempt(sending)
    setMessage(null)
    if (Object.keys(e).length) return
    setPending(sending ? "send" : "draft")
    try {
      const attributes: NewProduct["attributes"] = {}
      for (const a of details) {
        const v = attrs[a.code]
        if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue
        attributes[a.code] = a.type === "number" ? Number(v) : (v as string | boolean | string[])
      }
      setProgress("Saving the product…")
      const r = await createProductDraft({
        category_id: catId,
        title: basics.title,
        description: basics.description,
        brand: basics.brand,
        hs_code: basics.hs_code,
        pick_note: basics.pick_note,
        axes: usedAxes,
        variants: rows.map((row) => ({ values: row.values.map((v) => v.trim()), sku: row.sku, price: int(row.price), mrp: int(row.mrp), quantity: byBatch ? 0 : int(row.stock), size: readPackage(row.size, false).values })),
        attributes,
        declaration: {
          generic_name: legal.generic_name,
          manufacturer: { name: legal.maker_name, address: legal.maker_address },
          country_of_origin: legal.country,
          importer: legal.country !== "IN" ? { name: legal.importer_name, address: legal.importer_address } : null,
          net_quantity: { value: Number(legal.qty_value), unit: legal.qty_unit },
          consumer_care: { name: legal.care_name, phone: legal.care_phone, email: legal.care_email, address: legal.care_address },
          warranty: legal.warranty === "none" ? "No warranty" : legal.warranty === "yes" ? legal.warranty_text : "",
        },
      })
      if (r.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
      if (!r.ok || !r.productId) {
        setMessage(r.message ?? "Couldn't save. Please try again.")
        if (r.productId) router.push(`/${countryCode}/seller/products?status=draft`)
        return
      }
      const id = r.productId
      const upload = async (path: string, body: FormData) => {
        const res = await fetch(path, { method: "POST", body })
        const data = await res.json().catch(() => ({}))
        return res.ok ? null : String(data?.message ?? "The upload didn't work.")
      }
      const problems: string[] = []
      for (let i = 0; i < photos.length; i += 8) {
        setProgress(`Uploading photos (${Math.min(i + 8, photos.length)} of ${photos.length})…`)
        const fd = new FormData()
        photos.slice(i, i + 8).forEach((f) => fd.append("files", f))
        const err = await upload(`/api/seller/products/${id}/images`, fd)
        if (err) problems.push(`Photos: ${err}`)
      }
      if (beauty && labFile) {
        setProgress("Uploading the lab report…")
        const fd = new FormData()
        Object.entries(lab).forEach(([k, v]) => fd.set(k, v))
        const results = labResults.map((r) => ({ test: r.test.trim(), result: r.result.trim() })).filter((r) => r.test && r.result)
        if (results.length) fd.set("results", JSON.stringify(results))
        fd.set("file", labFile)
        const err = await upload(`/api/seller/products/${id}/lab-report`, fd)
        if (err) problems.push(`Lab report: ${err}`)
      }
      if (sending && !problems.length) {
        setProgress("Sending to Mike…")
        const m = await moveProduct({ productId: id, move: "submit" })
        if (!m.ok) problems.push(m.message ?? "It couldn't be sent for review.")
      }
      const status = sending && !problems.length ? "pending" : "draft"
      if (problems.length) {
        sessionStorage.setItem("sbm-add-product-note", `Saved as a draft. Still to fix: ${problems.join(" ")}`)
      }
      router.push(`/${countryCode}/seller/products?status=${status}`)
      router.refresh()
    } finally {
      setPending(null)
      setProgress(null)
    }
  }

  const errors: Record<string, string> = attempt === null ? {} : validate(attempt)
  const err = (k: string) => errors[k]

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void save(true)
      }}
      className="flex max-w-[920px] flex-col gap-5"
    >
      <div className="flex flex-col gap-1.5">
        <p className="text-label uppercase text-ink-muted">Products · New listing</p>
        <h1 className="font-display text-display-l-phone sm:text-display-l">Add a product</h1>
        <p className="text-body-s text-ink-muted">The form changes with the category. Mike reviews every listing before it goes live.</p>
      </div>
      <FormFeedback errors={errors} message={message} />

      <Section n={1} title="Category">
        <Chips id="cat" legend="Category" options={categories.map((c) => [c.id, c.label])} value={catId ? [catId] : []} onChange={(v) => pickCategory(v[0])} error={err("cat")} />
      </Section>

      {set && (
        <>
          <Section n={2} title="Basics">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="p-title" className="sm:col-span-2" label="Product name" maxLength={200} value={basics.title} onChange={(e) => setBasics({ ...basics, title: e.target.value })} error={err("p-title")} />
              <Field id="p-brand" label="Brand (optional)" hint="The maker's own brand name, as on the label." maxLength={60} value={basics.brand} onChange={(e) => setBasics({ ...basics, brand: e.target.value })} />
              <Field id="p-hsn" label="HSN code (optional)" hint={<>Sets the GST rate on the invoice. <HelpTip tip={tips.hsn} /></>} inputMode="numeric" maxLength={8} value={basics.hs_code} onChange={(e) => setBasics({ ...basics, hs_code: e.target.value })} error={err("p-hsn")} />
              <div className="sm:col-span-2">
                <TextArea id="p-desc" label="Description (optional)" max={5000} value={basics.description} onChange={(v) => setBasics({ ...basics, description: v })} />
              </div>
              <Field id="p-pick" className="sm:col-span-2" label="Why Mike might pick it (optional)" hint={<>One line. Mike may rewrite it in his voice. <HelpTip tip={tips.pick_note} /></>} maxLength={70} value={basics.pick_note} onChange={(e) => setBasics({ ...basics, pick_note: e.target.value })} />
            </div>
          </Section>

          <Section
            n={3}
            title="Variants"
            help={
              byBatch
                ? `Each pack size is a variant with its own price and MRP. After you save, add stock batch by batch (batch number, made and best-before dates). Batches with less than ${set?.min_shelf_life_months ?? 6} months left aren't sold.`
                : "Each size or colour is a variant with its own price, MRP and stock."
            }
          >
            {axes.length > 1 && (
              <Chips id="axes" legend="Variants differ by" multiple options={axes.map((a) => [a.label, a.label])} value={usedAxes} onChange={chooseAxes} />
            )}
            <div className="flex flex-col gap-3">
              {rows.map((r, i) => (
                <fieldset key={i} className="grid grid-cols-2 gap-3 border-b border-line pb-3 sm:grid-cols-[repeat(var(--axes),minmax(0,1fr))_minmax(0,1fr)_96px_96px_80px_auto]" style={{ ["--axes" as string]: usedAxes.length }}>
                  <legend className="sr-only">Variant {i + 1}</legend>
                  {usedAxes.map((label, k) => {
                    const a = axes.find((x) => x.label === label)!
                    return a.options?.length ? (
                      <SelectField key={label} id={k === 0 ? `v-${i}-0` : undefined} label={label} value={r.values[k]} options={a.options.map((o) => [o, o])} onChange={(e) => setRow(i, { values: r.values.map((v, j) => (j === k ? e.target.value : v)) })} error={k === 0 ? err(`v-${i}-0`) : undefined} />
                    ) : (
                      <Field key={label} id={k === 0 ? `v-${i}-0` : undefined} label={label} maxLength={40} value={r.values[k]} onChange={(e) => setRow(i, { values: r.values.map((v, j) => (j === k ? e.target.value : v)) })} error={k === 0 ? err(`v-${i}-0`) : undefined} />
                    )
                  })}
                  <Field label="SKU (optional)" maxLength={60} value={r.sku} onChange={(e) => setRow(i, { sku: e.target.value })} />
                  <Field id={`v-${i}-price`} label="Price ₹" inputMode="numeric" value={r.price} onChange={(e) => setRow(i, { price: e.target.value })} error={err(`v-${i}-price`)} />
                  <Field id={`v-${i}-mrp`} label="MRP ₹" hint={i === 0 ? <HelpTip tip={tips.mrp} /> : undefined} inputMode="numeric" value={r.mrp} onChange={(e) => setRow(i, { mrp: e.target.value })} error={err(`v-${i}-mrp`)} />
                  {byBatch ? (
                    <span className="self-end pb-3 text-body-s text-ink-muted">Stock: by batch</span>
                  ) : (
                    <Field id={`v-${i}-stock`} label="Stock" inputMode="numeric" value={r.stock} onChange={(e) => setRow(i, { stock: e.target.value })} error={err(`v-${i}-stock`)} />
                  )}
                  {rows.length > 1 && (
                    <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="min-h-11 self-end text-body-s underline underline-offset-2">
                      Remove
                    </button>
                  )}
                  <YouGet price={int(r.price)} {...youGet(int(r.price))} />
                  <div className="col-span-full grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {PACKAGE_FIELDS.map((k) => (
                      <Field key={k} id={`v-${i}-${k}`} label={PACKAGE_LABEL[k]} inputMode="numeric" maxLength={6} value={r.size[k]} onChange={(e) => setRow(i, { size: { ...r.size, [k]: e.target.value } })} error={err(`v-${i}-${k}`)} />
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
            <p className="text-body-s text-ink-muted">
              &quot;You get&quot; is for one item sold on its own, before TCS. <HelpTip tip={tips.fee} />
            </p>
            <p className="text-body-s text-ink-muted">Weight and size: one item packed and ready to ship. The delivery charge uses them.</p>
            {rows.length < 100 && (
              <button type="button" onClick={() => setRows([...rows, emptyRow(usedAxes.length, rows[rows.length - 1]?.size)])} className="self-start border border-ink px-4 py-2.5 text-button uppercase">
                + Add a variant
              </button>
            )}
          </Section>

          {details.length > 0 && (
            <Section n={4} title="Details" help="Shoppers filter by these. Required ones are needed before Mike can review it.">
              <div className="grid gap-4 sm:grid-cols-2">
                {details.map((a) => (
                  <div key={a.code} className={a.type === "multi_select" ? "sm:col-span-2" : ""}>
                    <AttributeInput a={a} value={attrs[a.code]} onChange={(v) => setAttrs({ ...attrs, [a.code]: v as never })} error={err(`attr-${a.code}`)} />
                  </div>
                ))}
              </div>
            </Section>
          )}

          <Section n={5} title="Label details (Legal Metrology)" help="What the pack's label says. We filled in your business details; change them if the maker is someone else.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="l-generic" label="Common name" hint="e.g. Cotton kurta, Face oil" maxLength={120} value={legal.generic_name} onChange={(e) => setLegal({ ...legal, generic_name: e.target.value })} error={err("l-generic")} />
              <div className="grid grid-cols-[1fr_120px] gap-3">
                <Field id="l-qty" label="Net quantity" hint={<HelpTip tip={tips.net_quantity} />} inputMode="decimal" value={legal.qty_value} onChange={(e) => setLegal({ ...legal, qty_value: e.target.value })} error={err("l-qty")} />
                <SelectField label="Unit" value={legal.qty_unit} options={UNITS} onChange={(e) => setLegal({ ...legal, qty_unit: e.target.value })} placeholder="Unit" />
              </div>
              <Field id="l-maker" label="Manufacturer or packer" maxLength={120} value={legal.maker_name} onChange={(e) => setLegal({ ...legal, maker_name: e.target.value })} error={err("l-maker")} />
              <Field label="Their address" maxLength={400} value={legal.maker_address} onChange={(e) => setLegal({ ...legal, maker_address: e.target.value })} />
              <Field label="Country of origin" hint="2-letter code: IN for India" maxLength={2} value={legal.country} onChange={(e) => setLegal({ ...legal, country: e.target.value.toUpperCase() })} />
              {legal.country !== "IN" && (
                <>
                  <Field id="l-importer" label="Importer" maxLength={120} value={legal.importer_name} onChange={(e) => setLegal({ ...legal, importer_name: e.target.value })} error={err("l-importer")} />
                  <Field label="Importer's address" maxLength={400} value={legal.importer_address} onChange={(e) => setLegal({ ...legal, importer_address: e.target.value })} />
                </>
              )}
              <Field id="l-care" label="Customer care name" maxLength={120} value={legal.care_name} onChange={(e) => setLegal({ ...legal, care_name: e.target.value })} error={err("l-care")} />
              <Field label="Customer care phone" inputMode="tel" maxLength={20} value={legal.care_phone} onChange={(e) => setLegal({ ...legal, care_phone: e.target.value })} />
              <Field label="Customer care email" type="email" maxLength={200} value={legal.care_email} onChange={(e) => setLegal({ ...legal, care_email: e.target.value })} />
              <Field label="Customer care address" maxLength={400} value={legal.care_address} onChange={(e) => setLegal({ ...legal, care_address: e.target.value })} />
              <SelectField
                id="l-warranty"
                label="Warranty or guarantee"
                value={legal.warranty}
                options={[
                  ["none", "No warranty"],
                  ["yes", "It has a warranty"],
                ]}
                onChange={(e) => setLegal({ ...legal, warranty: e.target.value })}
                error={err("l-warranty")}
              />
              {legal.warranty === "yes" && (
                <div className="sm:col-span-2">
                  <TextArea id="l-warranty-text" label="What it covers" rows={3} max={500} value={legal.warranty_text} onChange={(v) => setLegal({ ...legal, warranty_text: v })} error={err("l-warranty-text")} hint="What is covered, for how long, and how to claim. Shoppers see this on the product page." />
                </div>
              )}
            </div>
          </Section>

          {beauty && (
            <Section n={6} title="Lab report (required for skin and hair care)" help="From a NABL-accredited lab. The product page shows these details and the report.">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="lab" label="Testing lab" maxLength={120} value={lab.lab_name} onChange={(e) => setLab({ ...lab, lab_name: e.target.value })} error={err("lab")} />
                <Field label="NABL certificate no." hint={<>e.g. TC-5678 <HelpTip tip={tips.nabl} /></>} maxLength={30} value={lab.nabl_certificate_no} onChange={(e) => setLab({ ...lab, nabl_certificate_no: e.target.value })} />
                <Field label="Report date" type="date" value={lab.report_date} onChange={(e) => setLab({ ...lab, report_date: e.target.value })} />
                <Field label="Batch number" hint={<HelpTip tip={tips.batch} />} maxLength={40} value={lab.batch_no} onChange={(e) => setLab({ ...lab, batch_no: e.target.value })} />
              </div>
              <fieldset className="flex flex-col gap-3">
                <legend className="pb-1.5 text-label uppercase text-ink-muted">Key results (optional)</legend>
                <p className="text-body-s text-ink-muted">Copy up to 10 results from the report, e.g. &ldquo;Microbial count: Within limits&rdquo;. Shoppers see these on the product page.</p>
                {labResults.map((r, i) => (
                  <div key={i} className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-end">
                    <Field label={`Test ${i + 1}`} maxLength={80} value={r.test} onChange={(e) => setLabResults(labResults.map((x, j) => (j === i ? { ...x, test: e.target.value } : x)))} />
                    <Field label="Result" maxLength={60} value={r.result} onChange={(e) => setLabResults(labResults.map((x, j) => (j === i ? { ...x, result: e.target.value } : x)))} />
                    {labResults.length > 1 && (
                      <button type="button" onClick={() => setLabResults(labResults.filter((_, j) => j !== i))} className="min-h-11 px-2 text-body-s underline underline-offset-2">
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                {labResults.length < 10 && (
                  <button type="button" onClick={() => setLabResults([...labResults, { test: "", result: "" }])} className="min-h-11 self-start text-body-s underline underline-offset-2">
                    Add a result
                  </button>
                )}
              </fieldset>
              <label className="flex flex-col gap-1.5 text-label uppercase text-ink-muted">
                Report PDF
                <input type="file" accept="application/pdf" onChange={(e) => setLabFile(e.target.files?.[0] ?? null)} className="text-body normal-case text-ink" />
              </label>
            </Section>
          )}

          <Section n={beauty ? 7 : 6} title="Photos" help="Five are best: front, back, side, close-up and on a model or in use. On a plain warm-grey backdrop, portrait (4:5). JPG, PNG or WebP, up to 10 MB each.">
            <input
              id="photos"
              type="file"
              multiple
              accept={PHOTO_TYPES.join(",")}
              aria-invalid={err("photos") ? true : undefined}
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []).filter((f) => PHOTO_TYPES.includes(f.type))
                setPhotos([...photos, ...picked].slice(0, MAX_PHOTOS))
                e.target.value = ""
              }}
              className="text-body"
            />
            {err("photos") && <p className="text-body-s text-error">{err("photos")}</p>}
            {photos.length > 0 && (
              <ul className="flex flex-col gap-1 text-body-s">
                {photos.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-3 border-b border-line py-1.5">
                    <span className="truncate">
                      Photo {i + 1}
                      {i === 0 ? " (main photo)" : ""} · {Math.max(1, Math.round(f.size / 1024))} KB
                    </span>
                    <button type="button" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="min-h-9 underline underline-offset-2">
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section n={beauty ? 8 : 7} title="Returns and payment">
            <p className="text-body-s">
              {beauty
                ? "Skin and hair care can't be returned once delivered, except when damaged or wrong."
                : `Returnable within ${catalogue.return_window_days ?? 3} days if unused, with tags and box. Mike can set a stricter rule for a product.`}
            </p>
            <p className="text-body-s text-ink-muted">Cash on delivery is decided by our team for each product.</p>
          </Section>

          {progress && <Note>{progress}</Note>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="outline" type="button" disabled={!!pending} onClick={() => void save(false)}>
              {pending === "draft" ? "Saving…" : "Save draft"}
            </Button>
            <Button type="submit" disabled={!!pending}>
              {pending === "send" ? "Sending…" : "Send to Mike for review"}
            </Button>
          </div>
        </>
      )}
    </form>
  )
}
