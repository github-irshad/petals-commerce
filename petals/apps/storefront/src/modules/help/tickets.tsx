import type { TicketCard, TicketStatus, TicketThread } from "@lib/data/tickets"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { TicketActions } from "./ticket-actions"

/*
 * My tickets (#186, design canvas "Help" tickets): the list on the left
 * (desktop) or on top (phones and tablets), the chosen ticket's thread
 * beside it. Server-rendered; replying and the buttons are in
 * TicketActions. Everything the shopper or our team wrote is shown as text.
 */

const BADGE: Record<TicketStatus, string> = {
  new: "bg-surface-200 text-ink",
  acknowledged: "bg-surface-200 text-ink",
  waiting: "bg-ink text-surface-100",
  resolved: "bg-[#e3eee6] text-[#2f6b45]",
  escalated: "bg-surface-200 text-ink",
}
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : ""
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "")

export function TicketList({ tickets, current }: { tickets: TicketCard[]; current?: string }) {
  return (
    <nav aria-label="Your tickets" className="flex w-full flex-col border-t border-ink lg:w-[320px] lg:shrink-0">
      {tickets.map((t) => {
        const on = t.id === current
        return (
          <LocalizedClientLink
            key={t.id}
            href={`/help/tickets/${t.id}`}
            aria-current={on ? "page" : undefined}
            className={`flex flex-col gap-1 border-b border-line px-3 py-3.5 text-left text-[14px] leading-5 text-ink no-underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${on ? "bg-surface-0" : ""}`}
            data-testid="ticket-card"
          >
            <span className="flex w-full justify-between gap-2">
              <span className="font-semibold">#{t.reference}</span>
              <span className={`rounded-soft px-2 py-px text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] ${BADGE[t.status]}`}>{t.status_label}</span>
            </span>
            <span>{t.subject}</span>
            <span className="text-[12px] leading-[18px] text-ink-muted">{[t.order_number ? `Order #${t.order_number}` : null, `updated ${when(t.updated_at)}`].filter(Boolean).join(" · ")}</span>
          </LocalizedClientLink>
        )
      })}
    </nav>
  )
}

function sla(t: TicketThread) {
  if (t.status === "resolved") return `Resolved ${day(t.resolved_at)}${t.resolved_by === "shopper" ? " · marked as solved by you" : ""}`
  if (t.status === "escalated") return "Passed to the grievance officer"
  const parts = [t.acknowledged_at ? `Acknowledged ${when(t.acknowledged_at)}` : `Received ${when(t.created_at)}`]
  if (t.resolve_by) parts.push(`Resolve by ${day(t.resolve_by)}`)
  return parts.join(" · ")
}

function Bubble({ me, who, at, text, photos }: { me: boolean; who: string; at: string; text: string; photos: number }) {
  return (
    <li className={`flex max-w-[92%] flex-col gap-1 sm:max-w-[78%] ${me ? "self-end" : "self-start"}`}>
      <span className={`text-[12px] leading-[18px] text-ink-muted ${me ? "text-right" : "text-left"}`}>
        {who} · {when(at)}
      </span>
      <p className={`m-0 whitespace-pre-line border px-3.5 py-3 text-[14px] leading-[22px] ${me ? "border-ink bg-ink text-surface-100" : "border-line bg-surface-100 text-ink"}`}>{text}</p>
      {photos > 0 && <span className={`text-[12px] leading-[18px] text-ink-muted ${me ? "text-right" : ""}`}>{photos === 1 ? "1 photo attached" : `${photos} photos attached`}</span>}
    </li>
  )
}

export function TicketThreadView({ ticket }: { ticket: TicketThread }) {
  return (
    <article aria-labelledby="tk-subject" className="w-full min-w-0 flex-1 border border-line bg-surface-0" data-testid="ticket-thread">
      <div className="flex flex-col gap-1.5 border-b border-line px-5 py-[18px]">
        <p className="m-0 text-label uppercase text-ink-muted">
          #{ticket.reference} · {ticket.status_label}
        </p>
        <h2 id="tk-subject" className="m-0 text-[18px] font-semibold leading-[26px]">
          {ticket.subject}
          {ticket.order_number ? ` · Order #${ticket.order_number}` : ""}
        </h2>
        <p className="m-0 text-[13px] leading-5 text-ink-muted">{sla(ticket)}</p>
        {ticket.seller && (
          <p className="m-0 text-[13px] leading-5">
            {ticket.seller.answered ? `${ticket.seller.name} has answered; we'll keep you updated here.` : `We've asked ${ticket.seller.name} to look into it and will keep you updated here.`}
          </p>
        )}
        {ticket.escalated_to && (
          <p className="m-0 text-[13px] leading-5">
            Now with the grievance officer as{" "}
            <LocalizedClientLink href={`/help/tickets/${ticket.escalated_to.id}`} className="underline underline-offset-2">
              #{ticket.escalated_to.reference}
            </LocalizedClientLink>
            .
          </p>
        )}
        {ticket.escalated_from && (
          <p className="m-0 text-[13px] leading-5">
            Escalated from{" "}
            <LocalizedClientLink href={`/help/tickets/${ticket.escalated_from.id}`} className="underline underline-offset-2">
              #{ticket.escalated_from.reference}
            </LocalizedClientLink>
            .
          </p>
        )}
      </div>
      <ol aria-label="Messages" className="m-0 flex list-none flex-col gap-4 p-5">
        <Bubble me who="You" at={ticket.created_at} text={ticket.description} photos={ticket.photos} />
        {ticket.messages.map((m) => (
          <Bubble key={m.id} me={m.from === "you"} who={m.from === "you" ? "You" : "Support"} at={m.at} text={m.body} photos={m.photos} />
        ))}
        {ticket.status === "resolved" && ticket.resolution_note && <Bubble me={false} who="Support · resolution" at={ticket.resolved_at ?? ticket.updated_at} text={ticket.resolution_note} photos={0} />}
      </ol>
      <TicketActions ticket={ticket} />
    </article>
  )
}
