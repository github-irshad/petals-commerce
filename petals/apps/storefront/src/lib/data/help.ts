import "server-only"
import { sdk } from "@lib/config"
import { forwardedClient } from "@lib/forwarded-client"

/*
 * The shop's help centre questions (#184; API GET /store/v1/help and
 * /store/v1/help/search). Edited by the admin in Help texts; cached for a
 * few minutes. Plain text, rendered as text.
 */
export type HelpFaq = { id: string; question: string; answer: string; pages: string[] }

export const HELP_TOPICS = ["orders", "returns", "payments", "account", "lab-reports", "selling"] as const
export type HelpTopic = (typeof HELP_TOPICS)[number]

export async function getHelpFaqs(): Promise<HelpFaq[] | null> {
  try {
    const { faqs } = await sdk.client.fetch<{ faqs: HelpFaq[] }>("/store/v1/help", { next: { revalidate: 300, tags: ["help"] }, cache: "force-cache" })
    return faqs
  } catch {
    return null
  }
}

/** Every word must match. null when search couldn't run. */
export async function searchHelpFaqs(q: string): Promise<HelpFaq[] | null> {
  const query = q.trim().replace(/\s+/g, " ").slice(0, 80)
  if (query.length < 2) return []
  try {
    // The visitor's IP goes along (with the shared secret), so the backend's rate limit counts
    // per shopper, not per storefront server. Only on this uncached call: the FAQ list is cached
    // for everyone and must not vary by visitor.
    const { faqs } = await sdk.client.fetch<{ faqs: HelpFaq[] }>("/store/v1/help/search", { query: { q: query }, headers: { ...(await forwardedClient()) }, cache: "no-store" })
    return faqs
  } catch {
    return null
  }
}
