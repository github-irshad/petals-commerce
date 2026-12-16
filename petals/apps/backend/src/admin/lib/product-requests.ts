import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Shoppers' product requests (board #95), via /admin/v1/product-requests. */
export type RequestStatus = "new" | "reviewed" | "added" | "declined"
export type ProductRequest = {
  id: string
  query: string
  details: string | null
  email: string | null
  status: RequestStatus
  admin_note: string | null
  created_at: string
}
export const REQUEST_STATUS: Record<RequestStatus, string> = { new: "New", reviewed: "Looked at", added: "Added to the shop", declined: "Not for us" }
export const REQUEST_PAGE_SIZE = 20

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export const useProductRequests = (status: RequestStatus | "all", offset: number) =>
  useQuery({
    queryKey: ["sbm-product-requests", status, offset],
    queryFn: () =>
      call<{ product_requests: ProductRequest[]; count: number }>(
        `/admin/v1/product-requests?limit=${REQUEST_PAGE_SIZE}&offset=${offset}${status === "all" ? "" : `&status=${status}`}`
      ),
  })

export function useUpdateProductRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; status?: RequestStatus; admin_note?: string | null }) =>
      call(`/admin/v1/product-requests/${id}`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-product-requests"] }),
  })
}
