"use server"

import { forwardedClient } from "@lib/forwarded-client"
import { getAuthHeaders } from "./cookies"

/*
 * My tickets (#186; API /store/v1/tickets[/:id]). Signed-in shopper only;
 * the backend looks every ticket up by its id and their customer id, so
 * someone else's is "not found". Replies with photos go through the
 * /api/help/tickets/:id/messages route handler (file size).
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const ID = /^tkt_[A-Za-z0-9]{1,60}$/
// Keep in step with PAGE in the tickets page.
const TICKETS_PAGE_SIZE = 20

export type TicketStatus = "new" | "acknowledged" | "waiting" | "resolved" | "escalated"
export type TicketCard = { id: string; reference: string; type: "grievance" | "problem"; status: TicketStatus; status_label: string; subject: string; preview: string; order_number: string | null; updated_at: string }
export type TicketThread = {
  id: string
  reference: string
  type: "grievance" | "problem"
  status: TicketStatus
  status_label: string
  subject: string
  order_id: string | null
  order_number: string | null
  reply_via: "sms" | "whatsapp" | "email" | null
  description: string
  photos: number
  created_at: string
  acknowledged_at: string | null
  resolve_by: string | null
  resolved_at: string | null
  resolved_by: "team" | "shopper" | null
  resolution_note: string | null
  updated_at: string
  escalated_to: { id: string; reference: string } | null
  escalated_from: { id: string; reference: string } | null
  can_reply: boolean
  can_solve: boolean
  can_reopen: boolean
  reopen_until: string | null
  can_escalate: boolean
  // The seller brought in when the issue is with the item (#93)
  seller: { name: string; answered: boolean } | null
  messages: { id: string; from: "you" | "team"; body: string; at: string; photos: number }[]
}
export type ActionResult = { ok: true; ticket: TicketThread; grievance?: { id: string; reference: string } } | { ok: false; message: string; sessionExpired?: boolean }

async function call<T>(path: string, init: { method?: string; body?: unknown; query?: Record<string, string> } = {}): Promise<{ status: number; data: T | null }> {
  const auth = await getAuthHeaders()
  if (!("authorization" in auth)) return { status: 401, data: null }
  const url = new URL(`${BASE}${path}`)
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v)
  try {
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
        ...auth,
        ...(await forwardedClient()),
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })
    return { status: res.status, data: (await res.json().catch(() => null)) as T | null }
  } catch {
    return { status: 0, data: null }
  }
}

export async function listMyTickets(page: number): Promise<{ tickets: TicketCard[]; count: number } | "signed_out" | "error"> {
  const offset = Math.max(0, page - 1) * TICKETS_PAGE_SIZE
  const r = await call<{ tickets: TicketCard[]; count: number }>("/store/v1/tickets", { query: { limit: String(TICKETS_PAGE_SIZE), offset: String(offset) } })
  if (r.status === 401) return "signed_out"
  return r.status === 200 && r.data ? r.data : "error"
}

/** The shopper's tickets about one of their orders (#93), for the order page; [] when there are none or they can't load. */
export async function listTicketsForOrder(orderId: string): Promise<TicketCard[]> {
  if (!/^order_[A-Za-z0-9]{1,60}$/.test(orderId)) return []
  const r = await call<{ tickets: TicketCard[] }>("/store/v1/tickets", { query: { order_id: orderId, limit: "10" } })
  return r.status === 200 && r.data ? r.data.tickets : []
}

export async function getMyTicket(id: string): Promise<TicketThread | null | "signed_out" | "error"> {
  if (!ID.test(id)) return null
  const r = await call<{ ticket: TicketThread }>(`/store/v1/tickets/${id}`)
  if (r.status === 401) return "signed_out"
  if (r.status === 404) return null
  return r.status === 200 && r.data ? r.data.ticket : "error"
}

function result(r: { status: number; data: { ticket?: TicketThread; grievance?: { id: string; reference: string }; message?: string } | null }): ActionResult {
  if ((r.status === 200 || r.status === 201) && r.data?.ticket) return { ok: true, ticket: r.data.ticket, grievance: r.data.grievance }
  if (r.status === 401) return { ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to carry on." }
  if (r.status === 404) return { ok: false, message: "We couldn't find this ticket in your account." }
  if (r.status === 429) return { ok: false, message: "Too many tries. Please wait a while and try again." }
  if (r.status === 0) return { ok: false, message: "We couldn't reach the shop. Check your connection and try again." }
  const msg = String(r.data?.message ?? "").replace(/^Invalid request:\s*/i, "")
  return { ok: false, message: r.status === 400 && msg && msg.length < 300 && !/field '/.test(msg) ? msg : "That didn't work. Please try again." }
}

export async function solveTicket(id: string): Promise<ActionResult> {
  if (!ID.test(id)) return { ok: false, message: "We couldn't find this ticket in your account." }
  return result(await call(`/store/v1/tickets/${id}/solve`, { method: "POST", body: {} }))
}

export async function reopenTicket(id: string): Promise<ActionResult> {
  if (!ID.test(id)) return { ok: false, message: "We couldn't find this ticket in your account." }
  return result(await call(`/store/v1/tickets/${id}/reopen`, { method: "POST", body: {} }))
}

export async function escalateTicket(id: string, reason: string): Promise<ActionResult> {
  if (!ID.test(id)) return { ok: false, message: "We couldn't find this ticket in your account." }
  const text = reason.trim().slice(0, 2000)
  if (text.length < 20) return { ok: false, message: "Tell the grievance officer what's still wrong, in at least 20 characters." }
  return result(await call(`/store/v1/tickets/${id}/escalate`, { method: "POST", body: { reason: text } }))
}
