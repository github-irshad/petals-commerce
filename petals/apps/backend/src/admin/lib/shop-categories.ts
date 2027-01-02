import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** The shop's category menu (#295, EC-334), via /admin/v1/shop-categories. */
export type ShopSubCategory = {
  id: string
  name: string
  handle: string
  product_count: number
  available: boolean
  hidden: boolean
  live: boolean
  /** Listed here for the products that suit Women or Men; the category itself is shared (EC-343). */
  suitable_for?: string | null
}
export type ShopCategory = ShopSubCategory & { in_header: boolean; shared: boolean; children: ShopSubCategory[] }
const KEY = ["sbm-shop-categories"]

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export const useShopCategories = () =>
  useQuery({ queryKey: KEY, queryFn: () => call<{ categories: ShopCategory[] }>("/admin/v1/shop-categories") })

export function useShowCategory() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, shown }: { id: string; shown: boolean }) => call(`/admin/v1/shop-categories/${id}`, { method: "POST", body: JSON.stringify({ shown }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  })
}

/** What shoppers see now, in one line. `parent` is the main category of a sub-category; `under` names where a shared category shows. */
export function categoryState(c: ShopSubCategory | ShopCategory, parent?: ShopCategory, under?: string[]): { color: "green" | "grey" | "orange"; text: string } {
  if (!c.available) return { color: "grey", text: "Category is switched off" }
  if (c.hidden) return { color: "grey", text: "Hidden by you" }
  if (parent?.hidden) return { color: "grey", text: `Hidden with ${parent.name}` }
  if (!c.product_count) return { color: "orange", text: "Waiting for a live product" }
  if (under) return under.length ? { color: "green", text: `Showing under ${under.join(" and ")}` } : { color: "grey", text: "Not showing under any main category" }
  if (!c.live) return { color: "grey", text: "Everything in it is hidden" }
  return { color: "green", text: "in_header" in c && !c.in_header ? "Showing, but not in the top bar (it is full)" : "Showing" }
}
