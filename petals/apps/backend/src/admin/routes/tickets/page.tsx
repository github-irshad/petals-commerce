import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ChatBubbleLeftRight } from "@medusajs/icons"
import { Badge, Button, Checkbox, Container, Heading, Input, StatusBadge, Table, Tabs, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { TICKET_PAGE_SIZE, TICKET_STATUS, useAskSeller, useReplyTicket, useSellerAnswer, useTickets, useUpdateTicket, whenIn, type Ticket, type TicketStatus, type TicketType, type TicketView } from "../../lib/tickets"

const COLOR: Record<TicketStatus, "blue" | "orange" | "green" | "purple" | "grey"> = { new: "blue", acknowledged: "orange", waiting: "purple", resolved: "green", escalated: "grey" }

function Due({ t }: { t: Ticket }) {
  if (t.status === "resolved") return <Text size="small" className="text-ui-fg-subtle">Resolved {whenIn(t.resolved_at)}</Text>
  return (
    <div className="flex flex-col">
      {t.status === "new" && (
        <Text size="small" className={t.acknowledge_overdue ? "text-ui-fg-error" : ""}>
          Acknowledge by {whenIn(t.acknowledge_by)}
          {t.acknowledge_overdue ? " · overdue" : ""}
        </Text>
      )}
      <Text size="small" className={t.resolve_overdue ? "text-ui-fg-error" : "text-ui-fg-subtle"}>
        Resolve by {whenIn(t.resolve_by)}
        {t.resolve_overdue ? " · overdue" : ""}
      </Text>
    </div>
  )
}

function Photos({ t, messageId }: { t: Ticket; messageId: string | null }) {
  const photos = t.attachments.filter((a) => (a.message_id ?? null) === messageId)
  if (!photos.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((a, i) => (
        <a key={a.id} href={`/admin/v1/tickets/${t.id}/attachments/${a.id}`} className="text-ui-fg-interactive txt-small underline">
          Photo {i + 1} ({Math.ceil(a.size_bytes / 1024)} KB)
        </a>
      ))}
    </div>
  )
}

/** Reply to the shopper (#186). They get a "you have a reply" email at their confirmed email, never the text. */
function Reply({ t }: { t: Ticket }) {
  const [body, setBody] = useState("")
  const reply = useReplyTicket()
  return (
    <div className="flex flex-col gap-2">
      <Textarea placeholder="Reply to the shopper (shown in their account)" maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
      <Button
        size="small"
        className="self-start"
        isLoading={reply.isPending}
        onClick={() =>
          body.trim().length < 2
            ? toast.error("Write the reply first.")
            : reply.mutate({ id: t.id, body: body.trim() }, { onSuccess: () => (setBody(""), toast.success("Reply sent. The ticket now waits for the shopper.")), onError: (e) => toast.error((e as Error).message) })
        }
      >
        Send reply
      </Button>
    </div>
  )
}

/**
 * The issue is with the item (#93): bring in the seller of the ticket's
 * package and record what they said. Sellers don't see tickets yet; our
 * team contacts them (Seller Centre's screen comes later).
 */
function Seller({ t }: { t: Ticket }) {
  const ask = useAskSeller()
  const answer = useSellerAnswer()
  const [pkg, setPkg] = useState("")
  const [text, setText] = useState("")
  const [share, setShare] = useState(true)
  const open = ["new", "acknowledged", "waiting"].includes(t.status)
  if (!t.order_id) return null
  if (!t.seller) {
    if (!open) return null
    return (
      <div className="flex flex-wrap items-center gap-2">
        {!t.package_order_id && <Input size="small" className="w-[240px]" placeholder="Package (order_…) if several" value={pkg} onChange={(e) => setPkg(e.target.value.trim())} />}
        <Button
          size="small"
          variant="secondary"
          isLoading={ask.isPending}
          onClick={() => ask.mutate({ id: t.id, package_order_id: pkg || undefined }, { onSuccess: () => toast.success("Seller brought in. Contact them and record their answer here."), onError: (e) => toast.error((e as Error).message) })}
        >
          Bring the seller in
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2 rounded-md border border-ui-border-base p-3">
      <Text size="small">
        <strong>Seller:</strong> {t.seller.name ?? t.seller.id} · asked {whenIn(t.seller.asked_at)}
        {t.seller.answered_at ? ` · answered ${whenIn(t.seller.answered_at)}` : " · waiting for their answer"}
      </Text>
      {t.seller.answer && (
        <Text size="small" className="whitespace-pre-line text-ui-fg-subtle">
          {t.seller.answer}
        </Text>
      )}
      {open && (
        <>
          <Textarea placeholder="What the seller said" maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
          <label className="flex items-center gap-2">
            <Checkbox checked={share} onCheckedChange={(v) => setShare(v === true)} />
            <Text size="small">Also send it to the shopper as our reply</Text>
          </label>
          <Button
            size="small"
            variant="secondary"
            className="self-start"
            isLoading={answer.isPending}
            onClick={() =>
              text.trim().length < 2
                ? toast.error("Write the seller's answer first.")
                : answer.mutate({ id: t.id, answer: text.trim(), share_with_shopper: share }, { onSuccess: () => (setText(""), toast.success("Saved.")), onError: (e) => toast.error((e as Error).message) })
            }
          >
            Save seller&apos;s answer
          </Button>
        </>
      )}
    </div>
  )
}

function Detail({ t }: { t: Ticket }) {
  const [note, setNote] = useState(t.admin_note ?? "")
  const [resolution, setResolution] = useState(t.resolution_note ?? "")
  const update = useUpdateTicket()
  const save = (body: { status?: TicketStatus; resolution_note?: string; admin_note?: string | null }, done: string) =>
    update.mutate({ id: t.id, ...body }, { onSuccess: () => toast.success(done), onError: (e) => toast.error((e as Error).message) })
  const contact = [t.contact_name, t.contact_email, t.contact_phone].filter(Boolean).join(" · ") || (t.customer_id ? "Signed-in shopper" : "—")
  return (
    <div className="flex flex-col gap-3 py-3">
      <Text size="small" className="text-ui-fg-subtle">
        Filed {whenIn(t.created_at)} · {contact}
        {t.reply_via ? ` · reply by ${t.reply_via === "sms" ? "SMS" : t.reply_via === "whatsapp" ? "WhatsApp" : "email"}` : ""}
        {t.order_number ? ` · order #${t.order_number}` : ""}
        {t.package_order_id ? ` · package ${t.package_order_id}` : ""}
        {t.line_item_id ? ` · item ${t.line_item_id}` : ""}
      </Text>
      {t.type === "grievance" && (
        <Text size="small" className="text-ui-fg-subtle">
          Acknowledgement email: {t.ack_sent_at ? `sent ${whenIn(t.ack_sent_at)}` : "not sent (acknowledge by hand)"}
        </Text>
      )}
      <Text size="small" className="whitespace-pre-line">
        {t.description}
      </Text>
      <Photos t={t} messageId={null} />
      {(t.escalated_to_id || t.escalated_from_id) && (
        <Text size="small" className="text-ui-fg-subtle">
          {t.escalated_to_id ? `Escalated by the shopper to grievance ticket ${t.escalated_to_id}; handle it there.` : `Escalated from problem ticket ${t.escalated_from_id}.`}
        </Text>
      )}
      {t.messages.length > 0 && (
        <ol className="flex flex-col gap-2">
          {t.messages.map((m) => (
            <li key={m.id} className={`rounded-md border p-3 ${m.author_type === "team" ? "border-ui-border-strong bg-ui-bg-base" : "border-ui-border-base bg-ui-bg-subtle"}`}>
              <Text size="xsmall" className="text-ui-fg-subtle">
                {m.author_type === "team" ? "Our team" : "Shopper"} · {whenIn(m.created_at)}
              </Text>
              <Text size="small" className="whitespace-pre-line">
                {m.body}
              </Text>
              <Photos t={t} messageId={m.id} />
            </li>
          ))}
        </ol>
      )}
      <Seller t={t} />
      {["new", "acknowledged", "waiting"].includes(t.status) && t.customer_id && <Reply t={t} />}
      {t.status === "new" && (
        <Button size="small" variant="secondary" className="self-start" isLoading={update.isPending} onClick={() => save({ status: "acknowledged" }, "Marked as acknowledged.")}>
          Mark as acknowledged
        </Button>
      )}
      {t.status === "escalated" ? null : t.status === "resolved" ? (
        <Text size="small">
          <strong>Resolution:</strong> {t.resolution_note ?? (t.resolved_by === "shopper" ? "Marked as solved by the shopper." : "—")}
        </Text>
      ) : (
        <>
          <Textarea placeholder="Resolution for the shopper (required to resolve)" maxLength={2000} value={resolution} onChange={(e) => setResolution(e.target.value)} />
          <Button
            size="small"
            className="self-start"
            isLoading={update.isPending}
            onClick={() => (resolution.trim().length < 5 ? toast.error("Write the resolution first (5 characters or more).") : save({ status: "resolved", resolution_note: resolution.trim() }, "Resolved."))}
          >
            Resolve
          </Button>
        </>
      )}
      <Textarea placeholder="Internal note (not shown to the shopper)" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button size="small" variant="secondary" className="self-start" isLoading={update.isPending} onClick={() => save({ admin_note: note.trim() || null }, "Note saved.")}>
        Save note
      </Button>
    </div>
  )
}

function Row({ t }: { t: Ticket }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Table.Row className="cursor-pointer" onClick={() => setOpen(!open)}>
        <Table.Cell>
          <span className="font-medium">{t.reference}</span>
        </Table.Cell>
        <Table.Cell>{t.type === "grievance" ? <Badge size="2xsmall">Grievance</Badge> : t.topic_label ?? "Problem"}</Table.Cell>
        <Table.Cell className="max-w-[320px] truncate text-ui-fg-subtle">{t.description}</Table.Cell>
        <Table.Cell>
          <Due t={t} />
        </Table.Cell>
        <Table.Cell>
          <StatusBadge color={COLOR[t.status]}>{TICKET_STATUS[t.status]}</StatusBadge>
        </Table.Cell>
      </Table.Row>
      {open && (
        <Table.Row>
          <td colSpan={5} className="bg-ui-bg-subtle px-6">
            <Detail t={t} />
          </td>
        </Table.Row>
      )}
    </>
  )
}

const VIEWS: { key: TicketView; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "overdue", label: "Overdue" },
  { key: "waiting", label: "Waiting for shopper" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
]

/**
 * /app/tickets: grievances (#47) and reported problems (#185). Grievances
 * must be acknowledged within 48 hours and resolved within one month
 * (Consumer Protection (E-Commerce) Rules, 2020); due dates show on each row.
 */
const TicketsPage = () => {
  const [type, setType] = useState<TicketType | "all">("all")
  const [view, setView] = useState<TicketView>("open")
  const [page, setPage] = useState(0)
  const { data, isLoading, isError, error } = useTickets(type, view, page * TICKET_PAGE_SIZE)
  const rows = data?.tickets ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Support tickets</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Grievances and reported problems. Acknowledge grievances within 48 hours and resolve them within one month.
        </Text>
      </div>
      <div className="flex flex-wrap gap-4 px-6 py-4">
        <Tabs value={type} onValueChange={(v) => (setType(v as TicketType | "all"), setPage(0))}>
          <Tabs.List>
            <Tabs.Trigger value="all">Everything</Tabs.Trigger>
            <Tabs.Trigger value="grievance">Grievances</Tabs.Trigger>
            <Tabs.Trigger value="problem">Problems</Tabs.Trigger>
          </Tabs.List>
        </Tabs>
        <Tabs value={view} onValueChange={(v) => (setView(v as TicketView), setPage(0))}>
          <Tabs.List>
            {VIEWS.map((v) => (
              <Tabs.Trigger key={v.key} value={v.key}>
                {v.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs>
      </div>
      {isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading tickets…</Text>
      ) : isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text>
      ) : rows.length === 0 ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">No tickets here.</Text>
      ) : (
        <>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Reference</Table.HeaderCell>
                <Table.HeaderCell>Type</Table.HeaderCell>
                <Table.HeaderCell>What happened</Table.HeaderCell>
                <Table.HeaderCell>Due</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {rows.map((t) => (
                <Row key={t.id} t={t} />
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination
            count={count}
            pageSize={TICKET_PAGE_SIZE}
            pageIndex={page}
            pageCount={Math.max(1, Math.ceil(count / TICKET_PAGE_SIZE))}
            canPreviousPage={page > 0}
            canNextPage={(page + 1) * TICKET_PAGE_SIZE < count}
            previousPage={() => setPage(page - 1)}
            nextPage={() => setPage(page + 1)}
          />
        </>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Support tickets", icon: ChatBubbleLeftRight })

export default TicketsPage
