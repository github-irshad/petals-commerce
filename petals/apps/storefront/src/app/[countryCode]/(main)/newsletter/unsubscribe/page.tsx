import { NewsletterAction } from "@modules/home/newsletter-action"

export const metadata = { title: "Unsubscribe from weekly picks", robots: { index: false } }

/** Weekly picks: the link from the email (board #94). */
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  const t = typeof token === "string" && /^[A-Za-z0-9_-]{32,64}$/.test(token) ? token : ""
  return <NewsletterAction kind="unsubscribe" token={t} />
}
