"use client"

import { useParams, useRouter } from "next/navigation"
import { useId, useState, useTransition } from "react"
import { savePackage } from "@lib/seller/product-actions"
import { PACKAGE_FIELDS, PACKAGE_LABEL, readPackage, type PackageField, type PackageText } from "@lib/seller/package-size"
import type { SellerVariant } from "@lib/seller/products"

const textOf = (v: SellerVariant): PackageText => ({ weight: v.weight ? String(v.weight) : "", length: v.length ? String(v.length) : "", width: v.width ? String(v.width) : "", height: v.height ? String(v.height) : "" })

/** A variant's packed weight and size (#207): shown on one line, flagged when missing, edited in place. */
export function PackageEditor({ productId, variant, name, locked }: { productId: string; variant: SellerVariant; name: string; locked: boolean }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(textOf(variant))
  const [errors, setErrors] = useState<Partial<Record<PackageField, string>>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()

  const summary = [variant.weight ? `${variant.weight.toLocaleString("en-IN")} g` : null, variant.length && variant.width && variant.height ? `${variant.length} × ${variant.width} × ${variant.height} cm` : null].filter(Boolean).join(" · ")
  const save = () => {
    const r = readPackage(text, true)
    setErrors(r.errors)
    setMessage(null)
    if (Object.keys(r.errors).length) return
    start(async () => {
      try {
        const res = await savePackage({ productId, variantId: variant.id, size: text })
        if (res.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
        if (!res.ok) return setMessage(res.message ?? "Couldn't save. Please try again.")
        setOpen(false)
        setSaved(true)
        router.refresh()
      } catch {
        setMessage("We couldn't reach the server. Check your connection and try again.")
      }
    })
  }

  if (!open) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-[12px] leading-[18px] text-ink-muted">
        <span className={variant.package_missing ? "text-error" : ""}>{variant.package_missing ? `Package weight or size missing${summary ? ` (${summary})` : ""}` : `Packed: ${summary}`}</span>
        {locked ? null : (
          <button
            type="button"
            aria-label={`${variant.package_missing ? "Add" : "Edit"} package weight and size for ${name}`}
            onClick={() => {
              setText(textOf(variant))
              setErrors({})
              setSaved(false)
              setOpen(true)
            }}
            className="min-h-11 font-medium text-ink underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
          >
            {variant.package_missing ? "Add" : "Edit"}
          </button>
        )}
        <span role="status">{saved ? "Saved" : ""}</span>
      </p>
    )
  }
  return (
    <form
      noValidate
      aria-label={`Package weight and size for ${name}`}
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
      className="flex flex-col gap-2 pb-2"
    >
      <p className="text-[12px] leading-[18px] text-ink-muted">Weigh and measure one item packed and ready to ship. The delivery charge uses this.</p>
      <div className="grid max-w-[520px] grid-cols-2 gap-2.5 sm:grid-cols-4">
        {PACKAGE_FIELDS.map((k, i) => (
          <label key={k} className="flex flex-col gap-1 text-[12px] leading-4 text-ink-muted">
            {PACKAGE_LABEL[k]}
            <input
              autoFocus={i === 0}
              inputMode="numeric"
              maxLength={6}
              value={text[k]}
              disabled={pending}
              aria-invalid={errors[k] ? true : undefined}
              aria-describedby={errors[k] ? `${id}-${k}` : undefined}
              onChange={(e) => setText({ ...text, [k]: e.target.value })}
              className="h-11 w-full rounded-[2px] border border-line-strong bg-surface-0 px-2.5 text-[14px] tabular-nums text-ink focus:outline focus:outline-2 focus:outline-ink"
            />
            {errors[k] && (
              <span id={`${id}-${k}`} className="text-error">
                {errors[k]}
              </span>
            )}
          </label>
        ))}
      </div>
      {message && (
        <p role="alert" className="text-[12px] leading-[18px] text-error">
          {message}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className="min-h-11 border border-ink bg-ink px-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-surface-100 disabled:opacity-60">
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={pending} onClick={() => setOpen(false)} className="min-h-11 px-3 text-[13px] underline underline-offset-2">
          Cancel
        </button>
      </div>
    </form>
  )
}
