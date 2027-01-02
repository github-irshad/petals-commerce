import "server-only"
import { sdk } from "@lib/config"
import type { ProductCardData } from "@modules/ui"

/** Cards from GET /store/v1/products (#32, #152). */
type Card = {
  id: string
  handle: string
  title: string
  thumbnail: string | null
  hover_image: string | null
  brand: string | null
  category: string | null
  why_picked: string | null
  is_mikes_pick: boolean
  price: number | null
  original_price: number | null
}

export async function listShopProducts(params: Record<string, unknown> = {}, countryCode = "in"): Promise<{ cards: ProductCardData[]; count: number } | null> {
  try {
    const { products, count } = await sdk.client.fetch<{ products: Card[]; count: number }>("/store/v1/products", {
      query: params,
      next: { revalidate: 60, tags: ["products"] },
      cache: "force-cache",
    })
    return {
      count,
      cards: products.map((p) => ({ ...p, href: `/${countryCode}/products/${p.handle}` })),
    }
  } catch {
    return null
  }
}

export async function listShopBrands(categoryId?: string): Promise<{ name: string; handle: string; product_count: number }[]> {
  try {
    const { brands } = await sdk.client.fetch<{ brands: { name: string; handle: string; product_count: number }[] }>("/store/v1/brands", {
      query: categoryId ? { category_id: categoryId } : undefined,
      next: { revalidate: 300, tags: ["brands"] },
      cache: "force-cache",
    })
    return brands
  } catch {
    return []
  }
}

/** Every category with a live product (#295), in the admin's order. `in_menu` is false for one the admin switched off: leave it out of menus, keep it where shoppers look for it (search filter, footer). */
export type ShopSubCategory = { id: string; name: string; handle: string; product_count: number; in_menu: boolean; suitable_for: string | null }
/**
 * A main category (Women) with its sub-categories (Clothing, Bags…), only
 * those with products. `shared` ones (Bags, EC-343) come last: the menus list
 * them under Women and Men, where `suitable_for` says which products to show.
 */
export type ShopCategory = Omit<ShopSubCategory, "suitable_for"> & { in_header: boolean; shared: boolean; children: ShopSubCategory[] }
/** The category's page; Bags under Men opens Bags with the Men filter on. */
export const categoryHref = (c: { handle: string; suitable_for?: string | null }) =>
  `/categories/${c.handle}${c.suitable_for ? `?${new URLSearchParams({ "attr[suitable_for]": c.suitable_for })}` : ""}`

export async function listShopCategories(): Promise<ShopCategory[]> {
  try {
    const { categories } = await sdk.client.fetch<{ categories: ShopCategory[] }>("/store/v1/shop-categories", {
      next: { revalidate: 60, tags: ["categories"] },
      cache: "force-cache",
    })
    // An answer saved before an update has no sub-categories yet.
    return categories.map((c) => ({ ...c, children: c.children ?? [] }))
  } catch {
    return []
  }
}

export type CategoryFilter = { code: string; label: string; type: string; options: string[] | null; unit: string | null; is_variant_axis: boolean }

/** The category's own filters (size, type, skin type…) from its attribute set. */
export async function listCategoryFilters(categoryId: string): Promise<CategoryFilter[]> {
  try {
    const { filters } = await sdk.client.fetch<{ filters: CategoryFilter[] }>(`/store/v1/product-categories/${categoryId}/filters`, {
      next: { revalidate: 300, tags: ["categories"] },
      cache: "force-cache",
    })
    return filters
  } catch {
    return []
  }
}

/** What the law lets shoppers see about a seller before buying (#281). */
export type SellerDetails = {
  legal_name: string | null
  business_type: string | null
  address: string | null
  contact: { name: string; phone: string; email: string } | null
  website: string | null
  gstin: string | null
  msme_number: string | null
}

/** Product page extras (GET /store/v1/products/:id/curation, #84/#204). */
export type ProductExtras = {
  curation: { is_mikes_pick: boolean; why_picked: string | null; size_fit_note: string | null; size_guide: { columns: string[]; rows: string[][] } | null; returnable: boolean; ships_in_days: number }
  brand: { name: string; handle: string } | null
  // away_until: first day back while the seller is on vacation (#116)
  seller: { name: string; city: string | null; away_until: string | null; details?: SellerDetails } | null
  low_stock: Record<string, number>
  // By variant: the lowest price in the 30 days before the sale (#280), and the sale price it goes with
  was_prices?: Record<string, { price: number; was: number }>
  pairs_with: { id: string; handle: string; title: string; thumbnail: string | null; brand: string | null; category: string | null; why_picked: string | null; price: number | null }[]
  declaration: {
    generic_name: string | null
    manufacturer: { name: string; address: string } | null
    packer: { name: string; address: string } | null
    importer: { name: string; address: string } | null
    country_of_origin: string | null
    net_quantity: { value: number; unit: string } | null
    mrp: Record<string, number> | null
    consumer_care: { name: string; phone: string; email: string; address: string } | null
    manufactured_on: string | null
    dimensions: string | null
    // Terms, or "No warranty" (EC-285); null when the seller hasn't said
    warranty?: string | null
  } | null
  // "beauty" for skin and hair care: key facts, unit price and the lab block (#151)
  layout: "beauty" | "standard"
  lab_report: {
    lab_name: string
    nabl_certificate_no: string
    report_date: string
    batch_no: string
    results: { test: string; result: string }[]
    file_size: number
  } | null
  best_before: string | null
}

export async function getProductAttributes(productId: string): Promise<{ code: string; label: string; type: string; unit: string | null; value: unknown }[]> {
  try {
    const { attributes } = await sdk.client.fetch<{ attributes: { code: string; label: string; type: string; unit: string | null; value: unknown }[] }>(
      `/store/v1/products/${productId}/attributes`,
      { next: { revalidate: 60, tags: ["products"] }, cache: "force-cache" }
    )
    return attributes
  } catch {
    return []
  }
}

export async function getProductExtras(productId: string): Promise<ProductExtras | null> {
  try {
    return await sdk.client.fetch<ProductExtras>(`/store/v1/products/${productId}/curation`, {
      next: { revalidate: 60, tags: ["products"] },
      cache: "force-cache",
    })
  } catch {
    return null
  }
}
