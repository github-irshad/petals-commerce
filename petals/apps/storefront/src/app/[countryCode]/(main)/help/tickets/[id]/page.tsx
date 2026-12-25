import { Metadata } from "next"
import { TicketsScreen } from "@modules/help/tickets-page"

export const metadata: Metadata = { title: "My tickets", robots: { index: false } }

/** One of the shopper's tickets (#186). Someone else's shows as not found. */
export default async function MyTicketPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  return <TicketsScreen id={id} />
}
