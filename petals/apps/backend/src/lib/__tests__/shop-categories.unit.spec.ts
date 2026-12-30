import { arrangeCategories, type CategoryRow } from "../shop-categories"

const row = (handle: string, over: Partial<CategoryRow> = {}): CategoryRow => ({ id: `pcat_${handle}`, name: handle, handle, is_active: true, is_internal: false, metadata: null, product_count: 1, ...over })
const names = (rows: { handle: string }[]) => rows.map((r) => r.handle)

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
    expect(names(all.filter((c) => c.live))).toEqual(["ok"])
  })

  it("fills the header with six, not counting the ones that don't show", () => {
    const all = arrangeCategories([row("empty", { product_count: 0 }), ...["1", "2", "3", "4", "5", "6", "7"].map((n) => row(n))])
    expect(names(all.filter((c) => c.in_header))).toEqual(["1", "2", "3", "4", "5", "6"])
    expect(all.find((c) => c.handle === "7")).toMatchObject({ live: true, in_header: false })
  })
})
