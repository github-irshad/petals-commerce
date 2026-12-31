import type { ResolvedAttributeSet } from "../attributes"
import { importColumns, importTemplate, parseCsv, planImport } from "../product-import"

const attr = (code: string, label: string, extra: Partial<ResolvedAttributeSet["attributes"][number]> = {}) => ({
  id: code,
  code,
  label,
  type: "text" as const,
  options: null,
  unit: null,
  is_required: false,
  is_filterable: false,
  is_variant_axis: false,
  rank: 0,
  ...extra,
})

const set: ResolvedAttributeSet = {
  id: "aset_1",
  handle: "apparel",
  name: "Apparel",
  requires_lab_report: false,
  tracks_batches: false,
  min_shelf_life_months: 0,
  attributes: [
    attr("size", "Size", { type: "select", options: ["S", "M", "L", "30 ml"], is_variant_axis: true, rank: 1 }),
    attr("colour", "Colour", { is_variant_axis: true, rank: 2 }),
    attr("fabric", "Fabric", { type: "select", options: ["Cotton", "Linen"], is_required: true, rank: 3 }),
    attr("care", "Care", { rank: 4 }),
    attr("tags", "Occasion", { type: "multi_select", options: ["Work", "Festive"], rank: 5 }),
  ],
}

const csv = (rows: string[][]) => [importColumns(set), ...rows].map((r) => r.join(",")).join("\n")
const row = (o: Record<string, string>) => importColumns(set).map((c) => o[c] ?? "")

describe("parseCsv", () => {
  it("reads quotes, escaped quotes, commas and line breaks inside cells", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,"two\nlines",3\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "two\nlines", "3"],
    ])
    expect(parseCsv("﻿x,y")).toEqual([["x", "y"]])
    expect(() => parseCsv('a,"b')).toThrow(/never closed/)
  })
})

describe("importTemplate", () => {
  it("lists the category's columns and can't be run as a formula", () => {
    expect(importColumns(set)).toEqual(expect.arrayContaining(["product_ref", "Size", "Colour", "price", "mrp", "stock", "Fabric", "Occasion", "care_email"]))
    const t = importTemplate({ attributes: [attr("x", "=HYPERLINK(1)")] })
    expect(t.startsWith("﻿")).toBe(true)
    expect(t).toContain("'=HYPERLINK(1)")
  })
})

describe("planImport", () => {
  it("groups rows by product_ref into one product with its variants, details and MRP", () => {
    const plan = planImport(
      csv([
        row({ product_ref: "K1", title: "Kurta", brand: "Kochi Looms", Size: "M", price: "1450", mrp: "1600", stock: "5", Fabric: "Cotton", Occasion: "Work; Festive", generic_name: "Kurta", country_of_origin: "in", warranty: "No warranty" }),
        row({ product_ref: "K1", Size: "L", price: "1450", mrp: "1600", stock: "3" }),
        row({ product_ref: "S2", title: "Shirt", Size: "M", Colour: "Blue", price: "990", mrp: "990", Fabric: "Linen" }),
      ]),
      set,
      "pcat_1"
    )
    expect(plan.errors).toEqual([])
    expect(plan.products).toHaveLength(2)
    const [k, s] = plan.products
    expect(k).toMatchObject({
      product_ref: "K1",
      rows: [2, 3],
      brand: "Kochi Looms",
      attributes: { fabric: "Cotton", tags: ["Work", "Festive"] },
      declaration: { generic_name: "Kurta", country_of_origin: "IN", warranty: "No warranty" },
      mrp: { M: 1600, L: 1600 },
    })
    expect(k.product.options).toEqual([{ title: "Size", values: ["M", "L"] }])
    expect(k.product.variants.map((v) => v.quantity)).toEqual([5, 3])
    expect(s.product.options.map((o) => o.title)).toEqual(["Size", "Colour"])
    expect(s.product.variants[0].title).toBe("M / Blue")
  })

  it("lists each bad row with its line and reason, and keeps the good products", () => {
    const plan = planImport(
      csv([
        row({ product_ref: "OK", title: "Good", Size: "M", price: "100", mrp: "100", Fabric: "Cotton" }),
        row({ product_ref: "P", title: "Pricey", Size: "M", price: "200", mrp: "150", Fabric: "Cotton" }),
        row({ product_ref: "", title: "No ref", price: "1", mrp: "1" }),
        row({ product_ref: "F", title: "Wrong fabric", Size: "M", price: "1", mrp: "1", Fabric: "Silk" }),
        row({ product_ref: "D", title: "Dup", Size: "M", price: "1", mrp: "1", Fabric: "Cotton" }),
        row({ product_ref: "D", title: "Other title", Size: "M", price: "1", mrp: "1" }),
        row({ product_ref: "B", title: "<b>x</b>", Size: "M", price: "1.5", mrp: "1", Fabric: "Cotton" }),
      ]),
      set,
      "pcat_1"
    )
    expect(plan.products.map((p) => p.product_ref)).toEqual(["OK"])
    const at = (n: number) => plan.errors.filter((e) => e.row === n).map((e) => e.message).join(" | ")
    expect(at(3)).toContain("can't be above the MRP")
    expect(at(4)).toContain("Fill in product_ref")
    expect(at(5)).toContain("Fabric")
    expect(at(7)).toContain("title differ from row 6")
    expect(at(8)).toContain("price")
    const size = planImport(csv([row({ product_ref: "Z", title: "Z", Size: "XXXL", price: "1", mrp: "1", Fabric: "Cotton" })]), set, "pcat_1")
    expect(size.errors[0].message).toContain("Size: use one of")
  })

  it("refuses files that don't match the template", () => {
    expect(planImport("product_ref,title,price,mrp,colour_code\nA,B,1,1,x", set, "pcat_1").errors[0].message).toContain("colour_code")
    expect(planImport("product_ref,title,price\nA,B,1", set, "pcat_1").errors[0].message).toContain("mrp")
    expect(planImport(importColumns(set).join(","), set, "pcat_1").errors[0].message).toContain("no product rows")
    expect(planImport('product_ref,"title', set, "pcat_1").errors[0].message).toContain("never closed")
  })

  it("reads packed weight and size per row, and explains bad ones (#207)", () => {
    const base = { product_ref: "K", title: "Kurta", Size: "M", price: "1", mrp: "1", Fabric: "Cotton" }
    const one = (o: Record<string, string>) => planImport(csv([row({ ...base, ...o })]), set, "pcat_1")
    expect(one({ weight_g: '"1,200"', length_cm: "30", width_cm: "25", height_cm: "5" }).products[0].product.variants[0]).toMatchObject({ weight: 1200, length: 30, width: 25, height: 5 })
    // Optional: older files and blank cells still import
    expect(one({}).products[0].product.variants[0].weight).toBeUndefined()
    expect(one({ weight_g: "0.4 kg" }).errors[0]).toMatchObject({ row: 2, message: expect.stringContaining("weight_g: Enter a whole number in grams") })
    expect(one({ weight_g: "90000" }).errors[0].message).toContain("weight_g: Use grams")
    expect(one({ length_cm: "30", width_cm: "20" }).errors[0].message).toContain("height_cm: Give length, width and height together")
  })

  it("keeps stock at 0 for categories that count by batch", () => {
    const plan = planImport(csv([row({ product_ref: "O", title: "Oil", Size: "30 ml", price: "1", mrp: "1", Fabric: "Cotton", stock: "4" })]), { ...set, tracks_batches: true }, "pcat_1")
    expect(plan.errors[0].message).toContain("counts stock by batch")
  })
})
