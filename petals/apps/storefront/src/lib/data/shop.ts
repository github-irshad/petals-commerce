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

export async function listShopProducts(params: Record<string, string | number> = {}, countryCode = "in"): Promise<{ cards: ProductCardData[]; count: number } | null> {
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

export async function listShopBrands(): Promise<{ name: string; handle: string; product_count: number }[]> {
  try {
    const { brands } = await sdk.client.fetch<{ brands: { name: string; handle: string; product_count: number }[] }>("/store/v1/brands", {
      next: { revalidate: 300, tags: ["brands"] },
      cache: "force-cache",
    })
    return brands
  } catch {
    return []
  }
}
