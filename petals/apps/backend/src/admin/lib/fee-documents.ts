import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { call, PAGE } from "./payouts"

/* Our monthly fee invoices to sellers (#123) through /admin/v1/fee-documents. */

export type FeeDocument = { id: string; type: "invoice" | "credit_note"; month: string; number: string; date: string; taxable_value: number; tax_total: number; total: number; seller_id: string }

export const useFeeDocuments = (sellerId: string, offset: number) =>
  useQuery({ queryKey: ["sbm-fee-documents", sellerId, offset], queryFn: () => call<{ documents: FeeDocument[]; count: number }>(`/admin/v1/fee-documents?limit=${PAGE}&offset=${offset}${sellerId ? `&seller_id=${sellerId}` : ""}`) })

export const useCreditFees = () => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; amount: number; reason: string; idempotency_key: string }) => call(`/admin/v1/fee-documents/${id}/credit`, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-fee-documents"] }),
  })
}
