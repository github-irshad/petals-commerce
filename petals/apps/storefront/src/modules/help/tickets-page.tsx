import { getAuthHeaders } from "@lib/data/cookies"
import { getMyTicket, listMyTickets } from "@lib/data/tickets"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { EmptyState, ErrorState, NotFoundState, SessionExpiredState, StatePanel } from "@modules/ui"
import { TicketList, TicketThreadView } from "./tickets"

const PAGE = 20

/** My tickets (#186): the list and one ticket's thread; `id` defaults to the latest ticket. */
export async function TicketsScreen({ id, page = 1 }: { id?: string; page?: number }) {
  if (!("authorization" in (await getAuthHeaders()))) {
    return (
      <StatePanel icon="user" label="My tickets" title="Sign in to see your tickets." primary={{ label: "Sign in", href: "/account" }} secondary={{ label: "Help centre", href: "/help" }}>
        Your tickets and our replies are kept in your account.
      </StatePanel>
    )
  }
  const list = await listMyTickets(page)
  if (list === "signed_out") return <SessionExpiredState />
  if (list === "error") return <ErrorState primary={{ label: "Try again", href: id ? `/help/tickets/${id}` : "/help/tickets" }}>Please try again. Your tickets are safe.</ErrorState>
  if (!list.count) {
    return (
      <EmptyState label="My tickets" title="No tickets yet." primary={{ label: "Report a problem", href: "/help/new" }} secondary={{ label: "Help centre", href: "/help" }}>
        When you report a problem or write to the grievance officer while signed in, it shows here with our replies.
      </EmptyState>
    )
  }
  const chosen = id ?? list.tickets[0]?.id
  const ticket = chosen ? await getMyTicket(chosen) : null
  if (ticket === "signed_out") return <SessionExpiredState />
  const pages = Math.max(1, Math.ceil(list.count / PAGE))

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 pb-14 pt-4 sm:px-8 sm:pb-16 sm:pt-6 lg:px-12 lg:pb-24 lg:pt-8">
      <LocalizedClientLink href="/help" className="inline-flex min-h-10 items-center gap-1.5 self-start text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        Help centre
      </LocalizedClientLink>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="m-0 font-display text-[36px] font-semibold leading-[1.05] sm:text-[48px]">My tickets</h1>
        <LocalizedClientLink href="/help/new" className="border-b border-ink pb-1 text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink">
          Report a problem
        </LocalizedClientLink>
      </div>
      <div className="flex flex-col items-start gap-6 lg:flex-row">
        <div className="flex w-full flex-col gap-3 lg:w-auto">
          <TicketList tickets={list.tickets} current={chosen} />
          {pages > 1 && (
            <nav aria-label="Ticket pages" className="flex gap-3 text-body-s">
              {page > 1 && <LocalizedClientLink href={`/help/tickets?page=${page - 1}`} className="underline underline-offset-2">Newer</LocalizedClientLink>}
              <span className="text-ink-muted">Page {page} of {pages}</span>
              {page < pages && <LocalizedClientLink href={`/help/tickets?page=${page + 1}`} className="underline underline-offset-2">Older</LocalizedClientLink>}
            </nav>
          )}
        </div>
        {ticket === "error" ? (
          <ErrorState headingLevel={2} primary={{ label: "Try again", href: `/help/tickets/${chosen}` }}>We couldn&apos;t load this ticket. Please try again.</ErrorState>
        ) : ticket === null ? (
          <NotFoundState headingLevel={2} primary={{ label: "All tickets", href: "/help/tickets" }} />
        ) : (
          <TicketThreadView ticket={ticket} />
        )}
      </div>
    </div>
  )
}
