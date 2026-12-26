import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Seller fees (#119), via /admin/v1/fee-versions. The server checks every rule in full (src/lib/fees.ts). */
export type FeeBand = { up_to: number | null; percent: number; fixed_fee: number }
export type FeeRules = { base: FeeBand[]; categories: { category_id: string; bands: FeeBand[] }[] }
export type FeeVersion = { id: string; effective_from: string; rules: FeeRules; note: string | null; created_at: string }
export type FeeOverview = { current: { version: string; effective_from: string | null; rules: FeeRules }; gst_percent: number; versions: FeeVersion[]; count: number }
export const FEE_PAGE_SIZE = 20

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export const useFees = (offset: number) =>
  useQuery({ queryKey: ["sbm-fees", offset], queryFn: () => call<FeeOverview>(`/admin/v1/fee-versions?limit=${FEE_PAGE_SIZE}&offset=${offset}`) })

type Category = { id: string; name: string; parent_category_id: string | null }

/** Every category with its full path, e.g. "Women › Sarees". */
export const useCategoryPaths = () =>
  useQuery({
    queryKey: ["sbm-fee-categories"],
    queryFn: async () => {
      const { product_categories: rows } = await call<{ product_categories: Category[] }>("/admin/product-categories?limit=1000&fields=id,name,parent_category_id")
      const byId = new Map(rows.map((c) => [c.id, c]))
      const path = (c: Category, depth = 0): string => {
        const parent = c.parent_category_id ? byId.get(c.parent_category_id) : undefined
        return parent && depth < 10 ? `${path(parent, depth + 1)} › ${c.name}` : c.name
      }
      return rows.map((c) => ({ id: c.id, path: path(c) })).sort((a, b) => a.path.localeCompare(b.path))
    },
  })

export const usePublishFees = () => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { effective_from?: string; note?: string; rules: FeeRules }) =>
      call("/admin/v1/fee-versions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-fees"] }),
  })
}

export const useRemovePlannedFees = () => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => call(`/admin/v1/fee-versions/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-fees"] }),
  })
}
