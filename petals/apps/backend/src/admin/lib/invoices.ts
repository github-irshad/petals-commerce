import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* GST invoices per package (#90) through /admin/v1/packages/:id/invoice. */

export type InvoicePanel = {
  invoice: { id: string; number: string; invoice_date: string; total: number; tax_total: number; taxable_value: number; place_of_supply: string; buyer_gstin: string | null } | null
  credit_notes: { id: string; number: string; note_date: string; reason: string; total: number }[]
  can_issue: boolean
}

export const useInvoice = (orderId: string) =>
  useQuery({
    queryKey: ["sbm-invoice", orderId],
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/admin/v1/packages/${orderId}/invoice`, { credentials: "include" })
      if (res.status === 404) return null
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
      return body as InvoicePanel
    },
  })

export const useIssueInvoice = (orderId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const res = await fetch(`/admin/v1/packages/${orderId}/invoice`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
      return body as InvoicePanel
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sbm-invoice", orderId] }),
  })
}
