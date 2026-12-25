import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Grievances (#47) and reported problems (#185), via /admin/v1/tickets. */
export type TicketType = "grievance" | "problem"
export type TicketStatus = "new" | "acknowledged" | "waiting" | "resolved" | "escalated"
export type Ticket = {
  id: string
  reference: string
  type: TicketType
  status: TicketStatus
  topic: string | null
  topic_label: string | null
  customer_id: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  reply_via: "sms" | "whatsapp" | "email" | null
  order_id: string | null
  order_number: string | null
  package_order_id: string | null
  line_item_id: string | null
  description: string
  created_at: string
  acknowledge_by: string
  resolve_by: string
  ack_sent_at: string | null
  acknowledged_at: string | null
  resolved_at: string | null
  resolution_note: string | null
  admin_note: string | null
  acknowledge_overdue: boolean
  resolve_overdue: boolean
  attachments: { id: string; message_id: string | null; mime_type: string; size_bytes: number }[]
  messages: { id: string; author_type: "shopper" | "team"; author_id: string | null; body: string; created_at: string }[]
  resolved_by: "team" | "shopper" | null
  reopened_count: number
  escalated_to_id: string | null
  escalated_from_id: string | null
  seller: { id: string; name: string | null; asked_at: string | null; answer: string | null; answered_at: string | null } | null
}
export const TICKET_STATUS: Record<TicketStatus, string> = { new: "New", acknowledged: "Acknowledged", waiting: "Waiting for shopper", resolved: "Resolved", escalated: "Escalated to grievance" }
export const TICKET_PAGE_SIZE = 20
export type TicketView = "open" | "overdue" | TicketStatus | "all"

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export const useTickets = (type: TicketType | "all", view: TicketView, offset: number) =>
  useQuery({
    queryKey: ["sbm-tickets", type, view, offset],
    queryFn: () => {
      const q = new URLSearchParams({ limit: String(TICKET_PAGE_SIZE), offset: String(offset) })
      if (type !== "all") q.set("type", type)
      if (view === "overdue") q.set("overdue", "true")
      else if (view !== "all") q.set("status", view)
      return call<{ tickets: Ticket[]; count: number }>(`/admin/v1/tickets?${q}`)
    },
  })

export function useUpdateTicket() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; status?: TicketStatus; resolution_note?: string; admin_note?: string | null }) =>
      call<{ ticket: Ticket }>(`/admin/v1/tickets/${id}`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-tickets"] }),
  })
}

/** Our team's reply on a ticket (#186); the shopper gets a "you have a reply" email. */
export function useReplyTicket() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => call<{ ticket: Ticket }>(`/admin/v1/tickets/${id}/messages`, { method: "POST", body: JSON.stringify({ body }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-tickets"] }),
  })
}

/** Bring the seller in (#93), and record their answer (optionally passed to the shopper). */
export function useAskSeller() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, package_order_id }: { id: string; package_order_id?: string }) =>
      call<{ ticket: Ticket }>(`/admin/v1/tickets/${id}/seller`, { method: "POST", body: JSON.stringify(package_order_id ? { package_order_id } : {}) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-tickets"] }),
  })
}
export function useSellerAnswer() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, answer, share_with_shopper }: { id: string; answer: string; share_with_shopper: boolean }) =>
      call<{ ticket: Ticket }>(`/admin/v1/tickets/${id}/seller/answer`, { method: "POST", body: JSON.stringify({ answer, share_with_shopper }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-tickets"] }),
  })
}

/** Date and time in India. */
export const whenIn = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—"
