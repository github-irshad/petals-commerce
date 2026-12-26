import { z } from "@medusajs/framework/zod"
import { buildAttributeSchema, type AttributeDef, type ResolvedAttributeSet } from "./attributes"
import { SaveDeclaration } from "./declaration-validator"
import type { PackageSize } from "./package-size"
import { SetProductBrand } from "./product-brand"
import { SellerCreateProduct } from "../api/seller/v1/validators"

/*
 * Bulk product upload (board #111). One CSV per category, one row per
 * variant; rows with the same product_ref make one product. The columns
 * come from the category's attribute set, never a fixed list. Every row is
 * checked before anything is created, and each bad row is reported with
 * its line number and the reason; the good products are imported as drafts.
 */

export const MAX_IMPORT_BYTES = 1_000_000
export const MAX_IMPORT_ROWS = 500
export const MAX_IMPORT_PRODUCTS = 100

const BASE = ["product_ref", "title", "description", "brand", "hs_code", "pick_note"] as const
const VARIANT = ["sku", "price", "mrp", "stock", "weight_g", "length_cm", "width_cm", "height_cm"] as const
/** Packed weight and size (#207): optional columns, so older files still import. */
const PACKAGE = { weight: "weight_g", length: "length_cm", width: "width_cm", height: "height_cm" } as const
const LEGAL = [
  "generic_name",
  "manufacturer_name",
  "manufacturer_address",
  "country_of_origin",
  "net_quantity",
  "net_quantity_unit",
  "care_name",
  "care_phone",
  "care_email",
  "care_address",
  "importer_name",
  "importer_address",
] as const
const REQUIRED = ["product_ref", "title", "price", "mrp"]

const key = (s: string) => s.trim().toLowerCase()

/** The template's header row for a category's attribute set. */
export function importColumns(set: Pick<ResolvedAttributeSet, "attributes">): string[] {
  const attrs = [...set.attributes].sort((a, b) => a.rank - b.rank)
  return [
    ...BASE,
    ...attrs.filter((a) => a.is_variant_axis).map((a) => a.label),
    ...VARIANT,
    ...attrs.filter((a) => !a.is_variant_axis).map((a) => a.label),
    ...LEGAL,
  ]
}

/** A CSV cell that a spreadsheet can't run as a formula. */
const safeCell = (v: string) => {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The template file: a byte-order mark (so Excel reads UTF-8) and the header row. */
export const importTemplate = (set: Pick<ResolvedAttributeSet, "attributes">) => "﻿" + importColumns(set).map(safeCell).join(",") + "\r\n"

/**
 * RFC 4180 CSV: commas, double-quoted cells with "" for a quote, CRLF or LF
 * line ends. Throws on an unclosed quote.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "")
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += c
    } else if (c === '"' && cell === "") quoted = true
    else if (c === ",") {
      row.push(cell)
      cell = ""
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else cell += c
  }
  if (quoted) throw new Error("A quoted cell is never closed. Check for a stray \" character.")
  if (cell !== "" || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

export type RowError = { row: number; product_ref: string | null; message: string }

export type PlannedProduct = {
  product_ref: string
  rows: number[]
  product: z.infer<typeof SellerCreateProduct>
  brand: string | null
  attributes: Record<string, unknown>
  declaration: Record<string, unknown> | null
  // MRP by variant title, mapped to variant ids after creation
  mrp: Record<string, number>
}

export type ImportPlan = { products: PlannedProduct[]; errors: RowError[]; rows: number }

const int = (v: string) => (/^\d+$/.test(v.replace(/[,₹\s]/g, "")) ? Number(v.replace(/[,₹\s]/g, "")) : NaN)

function attributeValue(a: AttributeDef, raw: string): unknown {
  switch (a.type) {
    case "number": {
      const n = Number(raw)
      return Number.isFinite(n) ? n : raw
    }
    case "boolean":
      return /^(yes|y|true|1)$/i.test(raw) ? true : /^(no|n|false|0)$/i.test(raw) ? false : raw
    case "multi_select":
      return raw
        .split(/[;|]/)
        .map((s) => s.trim())
        .filter(Boolean)
    default:
      return raw
  }
}

const issueText = (e: z.ZodError, label: (path: PropertyKey[]) => string) =>
  e.issues.map((i) => `${label(i.path)}: ${i.message}`.replace(/^: /, "")).join(" ")

/** Checks every row and builds the products to create. Nothing is saved here. */
export function planImport(text: string, set: ResolvedAttributeSet, categoryId: string): ImportPlan {
  const errors: RowError[] = []
  const fail = (message: string): ImportPlan => ({ products: [], errors: [{ row: 0, product_ref: null, message }], rows: 0 })
  if (Buffer.byteLength(text, "utf8") > MAX_IMPORT_BYTES) return fail("The file is over 1 MB. Split it into smaller files.")
  let table: string[][]
  try {
    table = parseCsv(text)
  } catch (e) {
    return fail((e as Error).message)
  }
  const [header, ...body] = table
  if (!header || !header.some((h) => h.trim())) return fail("The file is empty. Start from the template for this category.")

  const known = new Map(importColumns(set).map((c) => [key(c), c]))
  const cols = header.map((h) => key(h))
  const unknown = header.filter((h, i) => h.trim() && !known.has(cols[i]))
  if (unknown.length) return fail(`These columns aren't in this category's template: ${unknown.join(", ")}. Download the template again.`)
  const missing = REQUIRED.filter((c) => !cols.includes(c))
  if (missing.length) return fail(`Add the missing columns: ${missing.join(", ")}.`)
  if (new Set(cols.filter(Boolean)).size !== cols.filter(Boolean).length) return fail("A column appears twice. Download the template again.")

  const rows = body
    .map((cells, i) => ({ n: i + 2, get: (c: string) => (cells[cols.indexOf(key(c))] ?? "").trim(), empty: cells.every((c) => !c.trim()) }))
    .filter((r) => !r.empty)
  if (!rows.length) return fail("There are no product rows under the header.")
  if (rows.length > MAX_IMPORT_ROWS) return fail(`Up to ${MAX_IMPORT_ROWS} rows per file. Split it into smaller files.`)

  const groups = new Map<string, typeof rows>()
  for (const r of rows) {
    const ref = r.get("product_ref")
    if (!ref) {
      errors.push({ row: r.n, product_ref: null, message: "Fill in product_ref. Rows with the same product_ref become one product." })
      continue
    }
    if (ref.length > 40) {
      errors.push({ row: r.n, product_ref: ref.slice(0, 40), message: "product_ref is too long (40 characters at most)." })
      continue
    }
    groups.set(ref, [...(groups.get(ref) ?? []), r])
  }
  if (groups.size > MAX_IMPORT_PRODUCTS) return fail(`Up to ${MAX_IMPORT_PRODUCTS} products per file. Split it into smaller files.`)

  const axes = set.attributes.filter((a) => a.is_variant_axis).sort((a, b) => a.rank - b.rank)
  const attrs = set.attributes.filter((a) => !a.is_variant_axis)
  const productCols = [...BASE.slice(1), ...attrs.map((a) => a.label), ...LEGAL]
  const products: PlannedProduct[] = []

  for (const [ref, group] of groups) {
    const first = group[0]
    const before = errors.length
    const err = (row: number, message: string) => errors.push({ row, product_ref: ref, message })

    // Product-level cells: on the first row; later rows leave them blank or repeat them.
    for (const r of group.slice(1)) {
      const differs = productCols.filter((c) => r.get(c) && r.get(c) !== first.get(c))
      if (differs.length) err(r.n, `${differs.join(", ")} differ from row ${first.n}. Leave them blank on the extra variant rows, or repeat them exactly.`)
    }

    // Options: the axis columns filled in for this product (e.g. Size, Colour).
    const used = axes.filter((a) => group.some((r) => r.get(a.label)))
    for (const r of group) {
      const blank = used.filter((a) => !r.get(a.label))
      if (blank.length) err(r.n, `Fill in ${blank.map((a) => a.label).join(" and ")} on every row of this product.`)
      for (const a of used) {
        const v = r.get(a.label)
        if (v && a.options?.length && !a.options.includes(v)) err(r.n, `${a.label}: use one of ${a.options.join(", ")}.`)
      }
    }
    const optionTitles = used.length ? used.map((a) => a.label) : ["Variant"]
    if (!used.length && axes.length && group.length > 1) err(first.n, `Fill in ${axes.map((a) => a.label).join(" or ")} so the variants can be told apart.`)
    if (used.length > 3) err(first.n, "Use at most 3 of the option columns.")

    const variants = group.map((r) => {
      const values = used.length ? used.map((a) => r.get(a.label)) : ["Standard"]
      const price = int(r.get("price"))
      const mrp = int(r.get("mrp"))
      const stockRaw = r.get("stock")
      const stock = stockRaw ? int(stockRaw) : 0
      if (!Number.isInteger(price) || price < 1) err(r.n, "price: Enter the selling price in whole rupees, e.g. 1450.")
      if (!Number.isInteger(mrp) || mrp < 1) err(r.n, "mrp: Enter the MRP in whole rupees.")
      else if (Number.isInteger(price) && price > mrp) err(r.n, "price: The selling price can't be above the MRP.")
      if (!Number.isInteger(stock)) err(r.n, "stock: Enter a whole number, or leave it blank for 0.")
      else if (set.tracks_batches && stock > 0) err(r.n, "stock: This category counts stock by batch. Leave stock blank and add batches after the import.")
      const size: PackageSize = {}
      for (const [k, col] of Object.entries(PACKAGE) as [keyof typeof PACKAGE, string][]) {
        const raw = r.get(col)
        if (!raw) continue
        const n = int(raw)
        if (Number.isInteger(n)) size[k] = n
        else err(r.n, `${col}: Enter a whole number in ${k === "weight" ? "grams" : "centimetres"}, or leave it blank.`)
      }
      return { row: r.n, size, values, sku: r.get("sku"), price, mrp, quantity: Number.isInteger(stock) ? stock : 0 }
    })

    const options = optionTitles.map((t, i) => ({ title: t, values: Array.from(new Set(variants.map((v) => v.values[i]))) }))
    const body = {
      title: first.get("title"),
      category_id: categoryId,
      ...(first.get("description") ? { description: first.get("description") } : {}),
      ...(first.get("hs_code") ? { hs_code: first.get("hs_code") } : {}),
      ...(first.get("pick_note") ? { pick_note: first.get("pick_note") } : {}),
      options,
      variants: variants.map((v) => ({
        title: v.values.join(" / ").slice(0, 80),
        ...(v.sku ? { sku: v.sku } : {}),
        options: Object.fromEntries(optionTitles.map((t, i) => [t, v.values[i]])),
        price: v.price,
        quantity: v.quantity,
        ...v.size,
      })),
    }
    const parsed = SellerCreateProduct.safeParse(body)
    if (!parsed.success && errors.length === before) {
      for (const i of parsed.error.issues) {
        const [k, idx, field] = i.path as (string | number)[]
        const row = k === "variants" && typeof idx === "number" ? variants[idx]?.row ?? first.n : first.n
        const col = k === "variants" ? (field === "quantity" ? "stock" : String(field) in PACKAGE ? PACKAGE[field as keyof typeof PACKAGE] : field === "options" ? optionTitles.join("/") : String(field ?? "variants")) : String(k ?? "")
        err(row, `${col ? `${col}: ` : ""}${i.message}`)
      }
    }

    const brand = first.get("brand") || null
    if (brand) {
      const b = SetProductBrand.safeParse({ name: brand })
      if (!b.success) err(first.n, `brand: ${b.error.issues[0]?.message ?? "Check the brand name."}`)
    }

    const attributes: Record<string, unknown> = {}
    for (const a of attrs) {
      const raw = first.get(a.label)
      if (raw) attributes[a.code] = attributeValue(a, raw)
    }
    const checked = buildAttributeSchema(set.attributes).safeParse(attributes)
    if (!checked.success) {
      const label = (p: PropertyKey[]) => attrs.find((a) => a.code === p[0])?.label ?? String(p[0] ?? "")
      err(first.n, issueText(checked.error, label))
    }

    let declaration: Record<string, unknown> | null = null
    if (LEGAL.some((c) => first.get(c))) {
      const g = (c: string) => first.get(c)
      const party = (n: string, a: string) => (g(n) || g(a) ? { name: g(n), address: g(a) } : undefined)
      const qty = g("net_quantity") ? Number(g("net_quantity")) : undefined
      const d = {
        ...(g("generic_name") ? { generic_name: g("generic_name") } : {}),
        ...(party("manufacturer_name", "manufacturer_address") ? { manufacturer: party("manufacturer_name", "manufacturer_address") } : {}),
        ...(party("importer_name", "importer_address") ? { importer: party("importer_name", "importer_address") } : {}),
        ...(g("country_of_origin") ? { country_of_origin: g("country_of_origin") } : {}),
        ...(qty !== undefined || g("net_quantity_unit") ? { net_quantity: { value: qty, unit: g("net_quantity_unit").toLowerCase() } } : {}),
        ...(["care_name", "care_phone", "care_email", "care_address"].some((c) => g(c))
          ? { consumer_care: { name: g("care_name"), phone: g("care_phone"), email: g("care_email"), address: g("care_address") } }
          : {}),
      }
      const legal = SaveDeclaration.safeParse(d)
      if (!legal.success) {
        const label = (p: PropertyKey[]) => p.map(String).join("_").replace("consumer_care", "care").replace(/_value$/, "")
        err(first.n, issueText(legal.error, label))
      } else declaration = legal.data as Record<string, unknown>
    }

    if (errors.length === before && parsed.success) {
      products.push({
        product_ref: ref,
        rows: group.map((r) => r.n),
        product: parsed.data,
        brand,
        attributes: checked.success ? (checked.data as Record<string, unknown>) : {},
        declaration,
        mrp: Object.fromEntries(variants.map((v) => [v.values.join(" / ").slice(0, 80), v.mrp])),
      })
    }
  }
  return { products, errors: errors.sort((a, b) => a.row - b.row), rows: rows.length }
}
