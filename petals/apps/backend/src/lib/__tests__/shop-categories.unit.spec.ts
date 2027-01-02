import { arrangeCategories, inMenuOrder, type CategoryNode, type CategoryRow } from "../shop-categories"

const row = (handle: string, over: Partial<CategoryRow> = {}): CategoryRow => ({ id: `pcat_${handle}`, name: handle, handle, parent_id: null, is_active: true, is_internal: false, metadata: null, product_count: 1, ...over })
const sub = (handle: string, parent: string, over: Partial<CategoryRow> = {}) => row(handle, { parent_id: `pcat_${parent}`, ...over })
const names = (rows: { handle: string }[]) => rows.map((r) => r.handle)
const live = (rows: { handle: string; live: boolean }[]) => names(rows.filter((r) => r.live))

describe("arrangeCategories", () => {
  it("puts ranked categories first and keeps the catalogue's order for the rest", () => {
    expect(names(arrangeCategories([row("c"), row("b", { metadata: { nav_rank: 2 } }), row("d"), row("a", { metadata: { nav_rank: 1 } })]))).toEqual(["a", "b", "c", "d"])
  })

  it("shows only active categories with products that aren't hidden", () => {
    const all = arrangeCategories([
      row("ok"),
      row("empty", { product_count: 0 }),
      row("hidden", { metadata: { nav_hidden: true } }),
      row("inactive", { is_active: false }),
      row("internal", { is_internal: true }),
    ])
    expect(live(all)).toEqual(["ok"])
  })

  it("fills the header with six, not counting the ones that don't show", () => {
    const all = arrangeCategories([row("empty", { product_count: 0 }), ...["1", "2", "3", "4", "5", "6", "7"].map((n) => row(n))])
    expect(names(all.filter((c) => c.in_header))).toEqual(["1", "2", "3", "4", "5", "6"])
    expect(all.find((c) => c.handle === "7")).toMatchObject({ live: true, in_header: false })
  })

  it("shows each sub-category by the same rules, under its main category", () => {
    const [women] = arrangeCategories([row("women"), sub("bags", "women"), sub("shoes", "women", { product_count: 0 }), sub("belts", "women", { metadata: { nav_hidden: true } })])
    expect(names(women.children)).toEqual(["bags", "shoes", "belts"])
    expect(live(women.children)).toEqual(["bags"])
  })

  it("hides the sub-categories of a hidden or inactive main category", () => {
    const [hidden] = arrangeCategories([row("women", { metadata: { nav_hidden: true } }), sub("bags", "women")])
    expect(live(hidden.children)).toEqual([])
    expect(hidden.children[0]).toMatchObject({ hidden: false, available: true })
    const [inactive] = arrangeCategories([row("women", { is_active: false }), sub("bags", "women")])
    expect(inactive.children[0]).toMatchObject({ available: false, live: false })
  })

  it("leaves out a main category when every sub-category with products is hidden", () => {
    const off = { metadata: { nav_hidden: true } }
    expect(live(arrangeCategories([row("women"), sub("bags", "women", off), sub("shoes", "women", { product_count: 0 })]))).toEqual([])
    expect(live(arrangeCategories([row("women"), sub("bags", "women", off), sub("shoes", "women")]))).toEqual(["women"])
  })
})

describe("shared categories (EC-343)", () => {
  const rows = (bags: Partial<CategoryRow> = {}, women: Partial<CategoryRow> = {}) =>
    arrangeCategories([row("bags", { product_count: 3, suits: { Women: 3 }, ...bags }), row("womens-wear", { product_count: 3, ...women }), row("mens-wear"), sub("shirts", "mens-wear")])

  it("are listed under Women and Men with their own counts, after the main categories", () => {
    const all = rows()
    expect(all.map((c) => [c.handle, c.shared, c.live, c.in_header])).toEqual([["womens-wear", false, true, true], ["mens-wear", false, true, true], ["bags", true, true, false]])
    expect(all[0].children).toEqual([expect.objectContaining({ handle: "bags", suitable_for: "Women", product_count: 3, live: true })])
    expect(all[1].children.map((c) => [c.handle, c.product_count, c.live])).toEqual([["shirts", 1, true], ["bags", 0, false]])
  })

  it("don't show when hidden, or when their only main category is", () => {
    const off = { metadata: { nav_hidden: true } }
    expect(live(rows(off))).toEqual(["mens-wear"])
    expect(live(rows({}, off))).toEqual(["mens-wear"])
  })

  it("can be hidden under Women only (EC-348)", () => {
    const all = rows({ suits: { Women: 2, Men: 1 }, metadata: { nav_hidden_for: ["Women"] } })
    expect(live(all)).toEqual(["mens-wear", "bags"])
    expect(all[0].children[0]).toMatchObject({ handle: "bags", hidden: true, live: false })
    expect(all[1].children[1]).toMatchObject({ handle: "bags", hidden: false, live: true })
    expect(all[2]).toMatchObject({ handle: "bags", hidden: false, live: true })
  })
})

it("inMenuOrder lists each sub-category after its parent and says where it is", () => {
  const node = (id: string, parent: string | null, rank: number, nav?: number): CategoryNode => ({ id, name: id, handle: id, parent_category_id: parent, rank, metadata: nav ? { nav_rank: nav } : null })
  const all = inMenuOrder([node("Men", null, 0, 2), node("Women", null, 1, 1), node("Bags", "Women", 1), node("Ethnic", "Women", 0), node("Fabrics", "Ethnic", 0), node("Belts", "Men", 0)])
  expect(all.map((c) => c.label)).toEqual(["Women", "Women: Ethnic", "Women: Fabrics", "Women: Bags", "Men", "Men: Belts"])
})
