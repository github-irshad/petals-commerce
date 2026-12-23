import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { HELP_MODULE } from "../modules/help"
import type HelpModuleService from "../modules/help/service"

/*
 * Help tips and FAQs (board #112). Text is plain (rendered as text, never
 * HTML). Locale falls back to English, so Malayalam can be added row by row.
 */

export const HELP_LOCALES = ["en", "ml"] as const
const PAGE = z.string().trim().regex(/^[a-z0-9-]{2,40}$/, "Use lowercase letters, digits and dashes.")
const plain = (max: number) =>
  z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), "Use plain text: no < or > characters.")

export const HelpEntryInput = z
  .object({
    kind: z.enum(["tip", "faq"]),
    audience: z.enum(["seller", "shopper"]).default("seller"),
    locale: z.enum(HELP_LOCALES).default("en"),
    key: z.string().trim().regex(/^[a-z0-9_]{2,40}$/, "Use lowercase letters, digits and underscores.").nullable().optional(),
    pages: z.array(PAGE).max(12).nullable().optional(),
    title: plain(160),
    body: plain(2000),
    rank: z.number().int().min(0).max(10_000).default(0),
    is_published: z.boolean().default(true),
  })
  .strict()
  .superRefine((e, ctx) => {
    if (e.kind === "tip" && !e.key) ctx.addIssue({ code: "custom", path: ["key"], message: "A tip needs a key, e.g. hsn." })
    if (e.kind === "faq" && !e.pages?.length) ctx.addIssue({ code: "custom", path: ["pages"], message: "Choose at least one page for this question." })
  })
export type HelpEntryInputType = z.infer<typeof HelpEntryInput>

export const HelpEntryUpdate = z
  .object({
    pages: z.array(PAGE).max(12).nullable().optional(),
    title: plain(160).optional(),
    body: plain(2000).optional(),
    rank: z.number().int().min(0).max(10_000).optional(),
    is_published: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change.")
export type HelpEntryUpdateType = z.infer<typeof HelpEntryUpdate>

export const HelpQuery = z
  .object({ page: PAGE.optional(), locale: z.enum(HELP_LOCALES).optional() })
  .strict()
export const HelpInsightsQuery = z.object({ audience: z.enum(["seller", "shopper"]).default("seller") }).strict()

export const HelpSearchQuery = z
  .object({ q: z.string().trim().min(2).max(80), locale: z.enum(HELP_LOCALES).optional() })
  .strict()

type Entry = { id: string; kind: "tip" | "faq"; key: string | null; pages: string[] | null; title: string; body: string; rank: number; locale: string }

/** Prefer the asked locale, fall back to English for anything not translated yet. */
function pickLocale(rows: Entry[], locale: string) {
  const byId = new Map<string, Entry>()
  for (const r of rows) {
    const slot = r.kind === "tip" ? `tip:${r.key}` : `faq:${r.title}:${r.rank}`
    const have = byId.get(slot)
    if (!have || (r.locale === locale && have.locale !== locale)) byId.set(slot, r)
  }
  return [...byId.values()]
}

async function published(container: MedusaContainer, audience: "seller" | "shopper", locale: string) {
  const help: HelpModuleService = container.resolve(HELP_MODULE)
  const rows = (await help.listHelpEntries(
    { audience, is_published: true, locale: Array.from(new Set([locale, "en"])) },
    { select: ["id", "kind", "key", "pages", "title", "body", "rank", "locale"], order: { rank: "ASC", created_at: "ASC" }, take: 1000 }
  )) as unknown as Entry[]
  return pickLocale(rows, locale)
}

const faqOut = (e: Entry) => ({ id: e.id, question: e.title, answer: e.body, pages: e.pages ?? [] })

/** Every tip, plus the FAQs for one page (or all FAQs when no page is given). */
export async function helpFor(container: MedusaContainer, audience: "seller" | "shopper", opts: { page?: string; locale?: string }) {
  const rows = await published(container, audience, opts.locale ?? "en")
  const tips = Object.fromEntries(rows.filter((r) => r.kind === "tip").map((r) => [r.key!, { title: r.title, body: r.body }]))
  const faqs = rows.filter((r) => r.kind === "faq" && (!opts.page || (r.pages ?? []).includes(opts.page))).map(faqOut)
  return { tips, faqs }
}

/**
 * Whether a search can be kept for the admin's "searches with no answer".
 * Shopper searches come from anonymous visitors, so anything that looks like
 * personal data is never stored: an email, a phone number, or any run of 6
 * or more digits (order, card, PIN or account numbers), even with spaces,
 * dots or dashes between them.
 */
export function canRecordSearch(q: string): boolean {
  // Fail closed: invisible format characters removed, digits counted in any script and with any separator.
  const s = q.normalize("NFKC").replace(/\p{Cf}/gu, "").trim()
  if (s.length < 3) return false
  if ((s.match(/\p{N}/gu) ?? []).length >= 6) return false
  if (/[@＠]/.test(s)) return false
  // Spelled-out emails: "name at gmail dot com", "name [at] gmail", "name(at)gmail".
  if (/\S\s*(\[at\]|\(at\)|\sat\s)\s*\S+\s*(\.|\[dot\]|\(dot\)|\sdot\s)\s*\S/i.test(s) || /\S+\s*(\[at\]|\(at\))\s*\S+/i.test(s)) return false
  return true
}

/** At most this many distinct "no answer" searches are kept per audience. */
export const MAX_SEARCH_MISSES = 500

/** FAQs whose question or answer contain every word of the query. Counts searches that find nothing (never ones that look like personal data). */
export async function searchHelp(container: MedusaContainer, audience: "seller" | "shopper", q: string, locale = "en") {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 6)
  const rows = await published(container, audience, locale)
  const results = rows
    .filter((r) => r.kind === "faq")
    .map((r) => {
      const hay = `${r.title} ${r.body}`.toLowerCase()
      const title = r.title.toLowerCase()
      const hits = words.filter((w) => hay.includes(w)).length
      return { r, hits, score: hits * 2 + words.filter((w) => title.includes(w)).length }
    })
    .filter((x) => words.length && x.hits === words.length)
    .sort((a, b) => b.score - a.score || a.r.rank - b.r.rank)
    .slice(0, 20)
    .map((x) => faqOut(x.r))
  if (!results.length && canRecordSearch(q)) await (container.resolve(HELP_MODULE) as HelpModuleService).recordMiss(audience, q, MAX_SEARCH_MISSES)
  return results
}
