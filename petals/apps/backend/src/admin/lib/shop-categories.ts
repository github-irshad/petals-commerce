import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** The shop's category menu (#295), via /admin/v1/shop-categories. */
export type ShopCategory = {
  id: string
  name: string
  handle: string
  label: string
  product_count: number
  available: boolean
  hidden: boolean
  live: boolean
  in_header: boolean
}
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

/** What shoppers see now, in one line. */
export function categoryState(c: ShopCategory): { color: "green" | "grey" | "orange"; text: string } {
  if (!c.available) return { color: "grey", text: "Category is switched off" }
  if (c.hidden) return { color: "grey", text: "Hidden by you" }
  if (!c.product_count) return { color: "orange", text: "Waiting for a live product" }
  return { color: "green", text: c.in_header ? "Showing" : "Showing, but not in the top bar (it is full)" }
}
