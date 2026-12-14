"use server"

import { backend, getSellerToken } from "./session"

/*
 * Seller Centre help (board #112): the "?" tips and page FAQs the admin
 * edits in Help texts. Read fresh on each page load, so a change needs no
 * deploy. If help can't be loaded the page still works, just without it.
 */
export type HelpTipText = { title: string; body: string }
export type HelpFaq = { id: string; question: string; answer: string; pages: string[] }
export type SellerHelp = { tips: Record<string, HelpTipText>; faqs: HelpFaq[] }

const EMPTY: SellerHelp = { tips: {}, faqs: [] }

export async function getSellerHelp(page?: string): Promise<SellerHelp> {
  const token = await getSellerToken()
  if (!token) return EMPTY
  const qs = page && /^[a-z0-9-]{2,40}$/.test(page) ? `?page=${page}` : ""
  const res = await backend<SellerHelp>(`/seller/v1/help${qs}`, { token })
  return res.ok ? res.data : EMPTY
}

export async function searchSellerHelp(q: string): Promise<{ ok: boolean; faqs: HelpFaq[]; message?: string }> {
  const query = q.trim().slice(0, 80)
  if (query.length < 2) return { ok: true, faqs: [] }
  const token = await getSellerToken()
  if (!token) return { ok: false, faqs: [], message: "Your session has ended. Please sign in again." }
  const res = await backend<{ faqs: HelpFaq[] }>(`/seller/v1/help/search?q=${encodeURIComponent(query)}`, { token })
  return res.ok ? { ok: true, faqs: res.data.faqs } : { ok: false, faqs: [], message: res.message }
}

/** Counts that a seller opened an FAQ, so the admin sees what's asked most. Best effort. */
export async function markFaqOpened(id: string): Promise<void> {
  if (!/^help_[A-Z0-9]{10,40}$/.test(id)) return
  const token = await getSellerToken()
  if (!token) return
  await backend(`/seller/v1/help/faqs/${id}/opened`, { token, method: "POST" })
}
