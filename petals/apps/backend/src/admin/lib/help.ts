import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Help tips and FAQs for the admin screen (board #112), via /admin/v1/help. */
export type HelpEntry = {
  id: string
  kind: "tip" | "faq"
  audience: "seller" | "shopper"
  locale: "en" | "ml"
  key: string | null
  pages: string[] | null
  title: string
  body: string
  rank: number
  is_published: boolean
  opened_count: number
  updated_at: string
}
export type HelpInsights = {
  most_opened: { id: string; title: string; opened_count: number }[]
  failed_searches: { query: string; count: number; last_at: string }[]
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = String(body?.message ?? "")
    throw new Error(/^Invalid request/i.test(msg) ? `Check the fields: ${msg.replace(/^Invalid request:?\s*/i, "")}` : msg || "Something went wrong. Please try again.")
  }
  return body as T
}

export const useHelpEntries = () => useQuery({ queryKey: ["sbm-help"], queryFn: () => call<{ help_entries: HelpEntry[] }>("/admin/v1/help") })
export const useHelpInsights = (audience: "seller" | "shopper") =>
  useQuery({ queryKey: ["sbm-help-insights", audience], queryFn: () => call<HelpInsights>(`/admin/v1/help/insights?audience=${audience}`) })

export function useSaveHelp() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<HelpEntry> & { id?: string }) =>
      id
        ? call(`/admin/v1/help/${id}`, { method: "POST", body: JSON.stringify(body) })
        : call("/admin/v1/help", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-help"] }),
  })
}

export function useDeleteHelp() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => call(`/admin/v1/help/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-help"] }),
  })
}

/** Seller Centre pages an FAQ can show on. */
export const SELLER_PAGES: [string, string][] = [
  ["dashboard", "Dashboard"],
  ["products", "Products"],
  ["add-product", "Add product"],
  ["bulk-upload", "Bulk upload"],
  ["batches", "Batches"],
  ["orders", "Orders"],
  ["returns", "Returns"],
  ["payouts", "Payouts"],
  ["settings", "Settings"],
  ["help", "Help page only"],
]

/** Help centre topics a shopper question can show under (#184); "common" also puts it in Common questions on /help. */
export const SHOPPER_PAGES: [string, string][] = [
  ["common", "Common questions (help home)"],
  ["orders", "Orders and delivery"],
  ["returns", "Returns and refunds"],
  ["payments", "Payments and COD"],
  ["account", "Account and sign-in"],
  ["lab-reports", "Lab reports and safety"],
  ["selling", "Selling on Selected by Mike"],
]
