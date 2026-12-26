"use client"

import { useParams, useRouter } from "next/navigation"
import { KeyboardEvent, useEffect, useRef, useState, useTransition } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { formatInr } from "@modules/ui"
import { editVariant, moveProduct } from "@lib/seller/product-actions"
import { PackageEditor } from "./package-editor"
import type { ListingStatus, SellerProduct, SellerVariant } from "@lib/seller/products"

/*
 * Seller Centre products table (board #108, design canvas "Seller Centre ·
 * Products"): stock and price edited in place, saved without a page reload.
 * A price change over 30% on a live product asks first, then goes to Mike.
 */

// Rupees with paise when there are any: fees and payouts are exact.
const money = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n)

export const STATUS_LABEL: Record<ListingStatus, string> = {
  draft: "Draft",
  pending: "Pending review",
  live: "Live",
  sent_back: "Sent back",
  inactive: "Inactive",
}
const STATUS_CLASS: Record<ListingStatus, string> = {
  draft: "border-ink-muted text-ink-muted",
  pending: "border-ink-muted text-ink-muted",
  live: "border-success text-success",
  sent_back: "border-error text-error",
  inactive: "border-ink-muted text-ink-muted",
}

function StatusPill({ status }: { status: ListingStatus }) {
  return (
    <span className={`inline-block rounded-[2px] border px-2 text-[11px] font-semibold uppercase leading-4 tracking-[0.06em] ${STATUS_CLASS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  )
}

function note(p: SellerProduct) {
  const s = p.listing.status
  if (s === "sent_back") return p.listing.sent_back_reason ?? "Open it to see what to change."
  if (s === "pending") return "Mike is reviewing it"
  if (s === "draft") return "Not sent for review"
  if (s === "inactive") return "Hidden from shoppers"
  return p.variants.every((v) => v.stock === 0) ? "Out of stock" : "Shoppers can buy it"
}

type Saved = { kind: "ok" | "error" | "review"; text: string } | null

/** A number box that saves on Enter or when you leave it. */
function InlineNumber({
  label,
  value,
  onSave,
  width,
  disabled,
  danger,
}: {
  label: string
  value: number | null
  onSave: (n: number) => Promise<void>
  width: string
  disabled?: boolean
  danger?: boolean
}) {
  const [text, setText] = useState(value === null ? "" : String(value))
  const last = useRef(value)
  useEffect(() => {
    last.current = value
    setText(value === null ? "" : String(value))
  }, [value])
  const commit = async () => {
    const n = Number(text.replace(/[,\s₹]/g, ""))
    if (text.trim() === "" || n === last.current) return setText(last.current === null ? "" : String(last.current))
    await onSave(n)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur()
    if (e.key === "Escape") {
      setText(last.current === null ? "" : String(last.current))
      e.currentTarget.blur()
    }
  }
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={onKey}
      className={`h-10 rounded-[2px] border border-line-strong bg-surface-0 px-2.5 text-[14px] tabular-nums focus:outline focus:outline-2 focus:outline-ink disabled:bg-surface-200 disabled:text-ink-muted ${width} ${danger ? "text-error" : "text-ink"}`}
    />
  )
}

function useVariantEditor(product: SellerProduct, variant: SellerVariant) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [v, setV] = useState(variant)
  const [saved, setSaved] = useState<Saved>(null)
  const [confirm, setConfirm] = useState<number | null>(null)
  useEffect(() => setV(variant), [variant])

  const run = async (change: { price?: number; quantity?: number }) => {
    setSaved(null)
    const r = await editVariant({ productId: product.id, variantId: v.id, ...change })
    if (r.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
    if (!r.ok) {
      setSaved({ kind: "error", text: r.message ?? "Couldn't save. Please try again." })
      setV({ ...v }) // put the old value back in the box
      return
    }
    setV({ ...v, ...(r.variant?.price !== undefined ? { price: r.variant.price, fees: r.variant.fees ?? null, you_get: r.variant.you_get ?? null } : {}), ...(r.variant?.stock !== undefined ? { stock: r.variant.stock } : {}) })
    if (r.backToReview) {
      setSaved({ kind: "review", text: "Saved. The price changed by more than 30%, so it's back with Mike for review." })
      router.refresh()
    } else setSaved({ kind: "ok", text: "Saved" })
  }
  const savePrice = async (n: number) => {
    const big = product.listing.status === "live" && v.price && Math.abs(n - v.price) / v.price > 0.3
    if (big && confirm !== n) {
      setConfirm(n)
      return
    }
    setConfirm(null)
    await run({ price: n })
  }
  return { v, saved, confirm, setConfirm, savePrice, saveStock: (n: number) => run({ quantity: n }), runPrice: (n: number) => run({ price: n }) }
}

function Feedback({ saved, confirm, onYes, onNo }: { saved: Saved; confirm: number | null; onYes: () => void; onNo: () => void }) {
  if (confirm !== null) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-[12px] leading-[18px]">
        <span>{formatInr(confirm)} is a change of more than 30%. Saving sends this product back to Mike for review.</span>
        <button type="button" onClick={onYes} className="min-h-8 border border-ink px-2 font-semibold uppercase tracking-[0.08em]">
          Save anyway
        </button>
        <button type="button" onClick={onNo} className="min-h-8 px-2 underline underline-offset-2">
          Cancel
        </button>
      </div>
    )
  }
  if (!saved) return null
  return (
    <p role={saved.kind === "error" ? "alert" : "status"} className={`text-[12px] leading-[18px] ${saved.kind === "error" ? "text-error" : saved.kind === "review" ? "text-ink" : "text-success"}`}>
      {saved.text}
    </p>
  )
}

const pricesLocked = (p: SellerProduct) => p.listing.status === "pending"

function VariantRow({ product, variant, multi }: { product: SellerProduct; variant: SellerVariant; multi: boolean }) {
  const e = useVariantEditor(product, variant)
  const { v } = e
  return (
    <div className="grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_88px_112px_minmax(0,0.9fr)_minmax(0,1.3fr)] items-center gap-x-3 px-4 pb-0.5 pt-2.5">
      <div className="min-w-0 pl-[52px] text-[13px] leading-5 text-ink-muted">
        {multi ? v.title : ""} {v.sku ? <span className="block text-[12px]">SKU {v.sku}</span> : null}
      </div>
      <div className="col-span-1">
        <Feedback saved={e.saved} confirm={e.confirm} onYes={() => e.runPrice(e.confirm!).then(() => e.setConfirm(null))} onNo={() => e.setConfirm(null)} />
      </div>
      <InlineNumber label={`Stock for ${product.title}${multi ? `, ${v.title}` : ""}`} value={v.stock} onSave={e.saveStock} width="w-[72px]" disabled={v.stock === null || product.tracks_batches} danger={v.stock === 0} />
      <InlineNumber label={`Price in rupees for ${product.title}${multi ? `, ${v.title}` : ""}`} value={v.price} onSave={e.savePrice} width="w-[96px]" disabled={pricesLocked(product)} />
      <span className="text-[14px] tabular-nums text-ink-muted">{v.mrp !== null ? formatInr(v.mrp) : "Not set"}</span>
      <span className="flex flex-col">
        <span className="text-[14px] font-semibold tabular-nums">{v.you_get !== null ? money(v.you_get) : "–"}</span>
        <span className="text-[12px] leading-4 text-ink-muted">{v.fees !== null ? `Fees ${money(v.fees)} incl. GST` : ""}</span>
      </span>
      <div className="col-span-full pl-[52px]">
        <PackageEditor productId={product.id} variant={variant} name={`${product.title}${multi ? `, ${v.title}` : ""}`} locked={pricesLocked(product)} />
      </div>
    </div>
  )
}

function ProductActions({ product }: { product: SellerProduct }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const s = product.listing.status
  const move: "submit" | "deactivate" | null = s === "live" ? "deactivate" : s === "draft" || s === "sent_back" || s === "inactive" ? "submit" : null
  const label = s === "live" ? "Take off sale" : s === "inactive" ? "Turn on" : s === "sent_back" ? "Send again" : "Send for review"
  return (
    <div className="flex flex-col items-end gap-1">
      {product.tracks_batches && (
        <LocalizedClientLink href={`/seller/products/${product.id}/batches`} className="inline-flex min-h-11 items-center text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink underline-offset-2 hover:underline">
          Stock by batch
        </LocalizedClientLink>
      )}
      {move && (
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null)
            const r = await moveProduct({ productId: product.id, move })
            if (r.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
            if (!r.ok) return setError(r.message ?? "Couldn't do that. Please try again.")
            router.refresh()
          })
        }
        className="inline-flex min-h-11 items-center text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink underline-offset-2 hover:underline disabled:text-ink-muted"
      >
        {pending ? "Saving…" : label}
      </button>
      )}
      {error && (
        <p role="alert" className="max-w-[260px] text-right text-[12px] leading-[18px] text-error">
          {error}
        </p>
      )}
    </div>
  )
}

function Thumb({ src, size }: { src: string | null; size: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- seller photos come from our media bucket; next/image domain setup lands with the product pages
    <img src={src} alt="" width={size} height={size * 1.25} loading="lazy" className="shrink-0 bg-photo-bg object-cover" style={{ width: size, height: size * 1.25 }} />
  ) : (
    <span aria-hidden="true" className="shrink-0 bg-photo-bg" style={{ width: size, height: size * 1.25 }} />
  )
}

/** Desktop table: one row per product, a sub-row per size or variant. */
export function ProductsTable({ products }: { products: SellerProduct[] }) {
  const head = ["Product", "Status", "Stock", "Price (₹)", "MRP", "You get"]
  return (
    <div role="table" aria-label="Products" className="hidden border border-line bg-surface-0 text-[14px] leading-5 lg:block">
      <div role="row" className="grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_88px_112px_minmax(0,0.9fr)_minmax(0,1.3fr)] gap-3 border-b border-ink px-4 py-2.5">
        {head.map((h) => (
          <span key={h} role="columnheader" className="text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink-muted">
            {h}
          </span>
        ))}
      </div>
      {products.map((p) => (
        <div key={p.id} role="rowgroup" className="border-b border-line last:border-b-0">
          <div role="row" className="flex items-center justify-between gap-3 px-4 pt-3">
            <div className="flex min-w-0 items-center gap-3">
              <Thumb src={p.thumbnail} size={40} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{p.title}</span>
                <span className="text-[12px] leading-[18px] text-ink-muted">
                  {[p.brand, `${p.variants.length} ${p.variants.length === 1 ? "variant" : "variants"}`].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="ml-2 flex flex-col items-start gap-1">
                <StatusPill status={p.listing.status} />
                <span className="text-[12px] leading-4 text-ink-muted">{note(p)}</span>
              </span>
            </div>
            <ProductActions product={p} />
          </div>
          {p.variants.map((v) => (
            <VariantRow key={v.id} product={p} variant={v} multi={p.variants.length > 1} />
          ))}
        </div>
      ))}
    </div>
  )
}

function VariantCard({ product, variant, multi }: { product: SellerProduct; variant: SellerVariant; multi: boolean }) {
  const e = useVariantEditor(product, variant)
  const { v } = e
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      {multi && <span className="text-[13px] font-medium">{v.title}</span>}
      <div className="grid grid-cols-2 gap-2.5">
        <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink-muted">
          Stock
          <InlineNumber label={`Stock for ${product.title}${multi ? `, ${v.title}` : ""}`} value={v.stock} onSave={e.saveStock} width="w-full h-11" disabled={v.stock === null || product.tracks_batches} danger={v.stock === 0} />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink-muted">
          Price (₹)
          <InlineNumber label={`Price in rupees for ${product.title}${multi ? `, ${v.title}` : ""}`} value={v.price} onSave={e.savePrice} width="w-full h-11" disabled={pricesLocked(product)} />
        </label>
      </div>
      <span className="text-[12px] leading-[18px] text-ink-muted">
        MRP {v.mrp !== null ? formatInr(v.mrp) : "not set"} · You get{" "}
        <strong className="font-semibold text-ink">{v.you_get !== null ? money(v.you_get) : "–"}</strong>
        {v.fees !== null ? ` · Fees ${money(v.fees)} incl. GST` : ""}
      </span>
      <PackageEditor productId={product.id} variant={variant} name={`${product.title}${multi ? `, ${v.title}` : ""}`} locked={pricesLocked(product)} />
      <Feedback saved={e.saved} confirm={e.confirm} onYes={() => e.runPrice(e.confirm!).then(() => e.setConfirm(null))} onNo={() => e.setConfirm(null)} />
    </div>
  )
}

/** Phones and tablets: one card per product. */
export function ProductCards({ products }: { products: SellerProduct[] }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 lg:hidden">
      {products.map((p) => (
        <article key={p.id} className="flex flex-col gap-3 border border-line bg-surface-0 p-3.5">
          <div className="flex items-start gap-3">
            <Thumb src={p.thumbnail} size={52} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[14px] font-semibold leading-5">{p.title}</span>
              {p.brand && <span className="text-[12px] leading-[18px] text-ink-muted">{p.brand}</span>}
              <StatusPill status={p.listing.status} />
              <span className="text-[12px] leading-[18px] text-ink-muted">{note(p)}</span>
            </div>
          </div>
          {p.variants.map((v) => (
            <VariantCard key={v.id} product={p} variant={v} multi={p.variants.length > 1} />
          ))}
          <div className="flex justify-end border-t border-line">
            <ProductActions product={p} />
          </div>
        </article>
      ))}
    </div>
  )
}

/** Search by name or SKU; updates the list 400 ms after typing stops. */
export function ProductSearch({ initial, status }: { initial: string; status?: string }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [q, setQ] = useState(initial)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const t = setTimeout(() => {
      const qs = new URLSearchParams()
      if (status) qs.set("status", status)
      if (q.trim()) qs.set("q", q.trim())
      router.replace(`/${countryCode}/seller/products${qs.size ? `?${qs}` : ""}`)
    }, 400)
    return () => clearTimeout(t)
  }, [q, status, countryCode, router])
  return (
    <input
      type="search"
      aria-label="Search products by name or SKU"
      placeholder="Search by name or SKU"
      maxLength={80}
      value={q}
      onChange={(e) => setQ(e.target.value)}
      className="h-11 min-w-0 max-w-[420px] flex-[1_1_240px] rounded-[2px] border border-line-strong bg-surface-0 px-3 text-body text-ink focus:outline focus:outline-2 focus:outline-ink"
    />
  )
}

export function ProductTabs({ tabs, current, q }: { tabs: Record<ListingStatus, number>; current?: ListingStatus; q?: string }) {
  const total = Object.values(tabs).reduce((a, b) => a + b, 0)
  const items: [ListingStatus | undefined, string, number][] = [
    [undefined, "All", total],
    ["live", "Live", tabs.live],
    ["pending", "Pending review", tabs.pending],
    ["sent_back", "Sent back", tabs.sent_back],
    ["draft", "Drafts", tabs.draft],
    ["inactive", "Inactive", tabs.inactive],
  ]
  return (
    <nav aria-label="Listing status" className="flex gap-2 overflow-x-auto border-b border-line [scrollbar-width:none]">
      {items.map(([key, label, n]) => {
        const on = key === current
        const qs = new URLSearchParams()
        if (key) qs.set("status", key)
        if (q) qs.set("q", q)
        return (
          <LocalizedClientLink
            key={label}
            href={`/seller/products${qs.size ? `?${qs}` : ""}`}
            aria-current={on ? "page" : undefined}
            className={`mr-2.5 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-1.5 text-[14px] leading-5 text-ink ${on ? "border-ink font-semibold" : "border-transparent"}`}
          >
            {label} ({n})
          </LocalizedClientLink>
        )
      })}
    </nav>
  )
}
