"use client"

import { useParams } from "next/navigation"
import { useState } from "react"
import { Button, buttonClasses, OfflineBanner } from "@modules/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import type { CatalogueCategory } from "@lib/seller/catalogue"
import { Note, SelectField } from "./form-bits"

/*
 * Bulk product upload (board #111): choose a category, download its CSV
 * template, fill it in, upload. The file is checked first: each bad row is
 * listed with its line number and the reason, and the good products can
 * then be imported as drafts. Photos are added per product afterwards.
 */

type RowError = { row: number; product_ref: string | null; message: string }
type Result = {
  ok: boolean
  message?: string
  sessionExpired?: boolean
  dry_run?: boolean
  rows?: number
  ready?: { product_ref: string; title: string; rows: number[] }[]
  created?: { product_ref: string; id: string; title: string; note?: string }[]
  errors?: RowError[]
}

const MAX_BYTES = 1_000_000

const BASE_HELP: [string, string][] = [
  ["product_ref", "Your own code for the product. Rows with the same code become one product, one row per size or colour."],
  ["title", "Product name, on the first row of each product. Leave product columns blank on the extra variant rows."],
  ["price, mrp", "Whole rupees. The price can't be above the MRP."],
  ["stock", "How many you have. Leave blank for 0."],
  ["weight_g, length_cm, width_cm, height_cm", "One item packed and ready to ship: whole grams and centimetres. Optional, but the delivery charge is an estimate until you add them."],
  ["brand, description, hs_code", "Optional. hs_code is the 4, 6 or 8 digit HSN code."],
  ["generic_name … care_address", "The legal label (Legal Metrology). Needed before a product can go for review; you can also add it later."],
]

export function BulkUpload({ categories }: { categories: CatalogueCategory[] }) {
  const { countryCode } = useParams<{ countryCode: string }>()
  const [catId, setCatId] = useState("")
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [pending, setPending] = useState<"check" | "import" | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const cat = categories.find((c) => c.id === catId)
  const set = cat?.attribute_set

  const send = async (dryRun: boolean, text = file?.text) => {
    if (!catId || !text) return
    setPending(dryRun ? "check" : "import")
    try {
      const res = await fetch("/api/seller/products/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ category_id: catId, csv: text, dry_run: dryRun }),
      })
      setResult((await res.json().catch(() => ({ ok: false, message: "Something went wrong. Please try again." }))) as Result)
    } catch {
      setResult({ ok: false, message: "We couldn't reach Seller Centre. Check your connection and try again." })
    } finally {
      setPending(null)
    }
  }

  const pick = async (f: File | undefined) => {
    setResult(null)
    setFile(null)
    setFileError(null)
    if (!f) return
    if (!/\.csv$/i.test(f.name)) return setFileError("Choose a .csv file. In Excel or Google Sheets, use Save as / Download as CSV.")
    if (f.size > MAX_BYTES) return setFileError("The file is over 1 MB. Split it into smaller files.")
    const text = await f.text()
    setFile({ name: f.name, text })
    await send(true, text)
  }

  const errors = result?.errors ?? []
  const ready = result?.ready ?? []
  const created = result?.created ?? []

  return (
    <div className="flex max-w-[920px] flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-label uppercase text-ink-muted">Products · Bulk upload</p>
        <h1 className="font-display text-display-l-phone sm:text-display-l">Upload many products at once</h1>
        <p className="text-body-s text-ink-muted">One file per category. Products are saved as drafts; add photos to each, then send them for review.</p>
      </div>
      <OfflineBanner />

      <section aria-labelledby="bu-1" className="flex flex-col gap-4 border border-line bg-surface-0 p-4 sm:p-6">
        <h2 id="bu-1" className="text-label uppercase">
          1. Choose a category and download its template
        </h2>
        <SelectField
          label="Category"
          value={catId}
          onChange={(e) => {
            setCatId(e.target.value)
            setResult(null)
            setFile(null)
          }}
          options={categories.map((c) => [c.id, c.label])}
        />
        {set && (
          <>
            <a href={`/api/seller/products/import/template?category_id=${catId}`} download className={`${buttonClasses("outline")} self-start`}>
              Download {cat.label} template (CSV)
            </a>
            <details className="text-body-s">
              <summary className="min-h-11 cursor-pointer content-center font-medium underline underline-offset-2">What goes in each column</summary>
              <dl className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                {BASE_HELP.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-medium">{k}</dt>
                    <dd className="text-ink-muted">{v}</dd>
                  </div>
                ))}
                {set.attributes.map((a) => (
                  <div key={a.code} className="contents">
                    <dt className="font-medium">
                      {a.label}
                      {a.is_required && !a.is_variant_axis ? " (required)" : ""}
                    </dt>
                    <dd className="text-ink-muted">
                      {a.is_variant_axis ? "Option: fill in on every row of a product that comes in more than one. " : ""}
                      {a.options?.length ? `One of: ${a.options.join(", ")}${a.type === "multi_select" ? " (several allowed, separated by ;)" : ""}.` : a.type === "boolean" ? "Yes or No." : a.type === "number" ? `A number${a.unit ? ` in ${a.unit}` : ""}.` : "Text."}
                    </dd>
                  </div>
                ))}
              </dl>
              {set.tracks_batches && <p className="mt-3">This category counts stock by batch: leave stock blank and add batches to each product after the import.</p>}
              {set.requires_lab_report && <p className="mt-2">Each product also needs its lab report, added from the product after the import.</p>}
            </details>
          </>
        )}
      </section>

      <section aria-labelledby="bu-2" className="flex flex-col gap-4 border border-line bg-surface-0 p-4 sm:p-6">
        <h2 id="bu-2" className="text-label uppercase">
          2. Upload the filled-in file
        </h2>
        <label className="flex flex-col gap-1.5 text-label uppercase text-ink-muted">
          CSV file (up to 1 MB, 100 products)
          <input type="file" accept=".csv,text/csv" disabled={!set || !!pending} onChange={(e) => pick(e.target.files?.[0])} className="text-body normal-case text-ink disabled:opacity-60" />
        </label>
        {!set && <p className="text-body-s text-ink-muted">Choose a category first.</p>}
        {fileError && <Note tone="alert">{fileError}</Note>}
        {pending === "check" && <Note>Checking {file?.name}…</Note>}
        {pending === "import" && <Note>Importing {ready.length} products. This can take a minute; keep this page open.</Note>}

        {result && !result.ok && (
          <Note tone="alert">
            {result.message ?? "Something went wrong. Please try again."}{" "}
            {result.sessionExpired && (
              <a href={`/${countryCode}/seller/login?expired=1`} className="underline underline-offset-2">
                Sign in again
              </a>
            )}
          </Note>
        )}

        {result?.ok && result.dry_run && !pending && (
          <div className="flex flex-col gap-3">
            <Note tone={ready.length ? "ok" : "alert"}>
              {ready.length} {ready.length === 1 ? "product is" : "products are"} ready to import
              {errors.length
                ? `; ${errors.length === 1 ? "1 row has a problem and will be skipped. Fix it" : `${errors.length} rows have problems and will be skipped. Fix them`} and upload the file again, or import ${ready.length === 1 ? "the good one" : "the good ones"} now.`
                : "."}
            </Note>
            {ready.length > 0 && (
              <Button type="button" onClick={() => send(false)} className="self-start">
                Import {ready.length} {ready.length === 1 ? "product" : "products"}
              </Button>
            )}
          </div>
        )}

        {result?.ok && !result.dry_run && !pending && (
          <div className="flex flex-col gap-3">
            <Note tone={created.length ? "ok" : "alert"}>
              {created.length === 1
                ? "1 product was saved as a draft. Next, add its photos and send it for review."
                : created.length
                  ? `${created.length} products were saved as drafts. Next, add photos to each and send them for review.`
                  : "No products were imported."}
            </Note>
            {created.length > 0 && (
              <ul className="flex flex-col divide-y divide-line border-y border-line text-body-s">
                {created.map((c) => (
                  <li key={c.id} className="flex flex-col gap-0.5 py-2.5">
                    <span>
                      <span className="text-ink-muted">{c.product_ref} · </span>
                      {c.title}
                    </span>
                    {c.note && <span className="text-error">{c.note}</span>}
                  </li>
                ))}
              </ul>
            )}
            <LocalizedClientLink href="/seller/products?tab=draft" className={`${buttonClasses("primary")} self-start`}>
              Go to drafts
            </LocalizedClientLink>
          </div>
        )}

        {result?.ok && errors.length > 0 && !pending && (
          <div className="flex flex-col gap-2">
            <h3 className="text-label uppercase">Rows with problems</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-body-s">
                <thead>
                  <tr>
                    <th scope="col" className="border-b border-ink py-2 pr-4 text-label uppercase">
                      Row
                    </th>
                    <th scope="col" className="border-b border-ink py-2 pr-4 text-label uppercase">
                      product_ref
                    </th>
                    <th scope="col" className="border-b border-ink py-2 text-label uppercase">
                      What to fix
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {errors.map((e, i) => (
                    <tr key={i} className="align-top">
                      <td className="border-b border-line py-2 pr-4 tabular-nums">{e.row || "File"}</td>
                      <td className="border-b border-line py-2 pr-4">{e.product_ref ?? "–"}</td>
                      <td className="border-b border-line py-2">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
