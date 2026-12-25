import { Metadata } from "next"
import { TicketsScreen } from "@modules/help/tickets-page"

export const metadata: Metadata = { title: "My tickets", robots: { index: false } }

/** My tickets (#186): the signed-in shopper's tickets, the latest one open. */
export default async function MyTicketsPage(props: { searchParams: Promise<{ page?: string }> }) {
  const { page } = await props.searchParams
  return <TicketsScreen page={Math.max(1, Math.min(1000, Number.parseInt(page ?? "1", 10) || 1))} />
}
