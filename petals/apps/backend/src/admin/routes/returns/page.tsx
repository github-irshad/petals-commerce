import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ArrowPath } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Input, StatusBadge, Table, Tabs, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { Link } from "react-router-dom"
import { MOVE_LABEL, NOTE_MOVES, PAGE, REFUND_COLOR, REFUND_LABEL, revealUpi, RISK_COLOR, RISK_LABEL, rupees, useMarkPaid, useMoveReturn, useReturn, useReturns } from "../../lib/order-care"

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
const STATUSES = ["all", "requested", "team_review", "approved", "pickup_scheduled", "picked_up", "received", "accepted", "claim_raised", "refunded", "rejected", "cancelled", "closed"]

/** One return: items, photos, pickup, risk, refund; the team's next steps. */
const ReturnDrawer = ({ id, onClose }: { id: string | null; onClose: () => void }) => {
  const { data: r, isLoading, isError, error } = useReturn(id)
  const move = useMoveReturn()
  const paid = useMarkPaid()
  const [note, setNote] = useState("")
  const [reference, setReference] = useState("")
  const [upi, setUpi] = useState<string | null>(null)
  const done = (msg: string) => ({ onSuccess: () => { toast.success(msg); setNote("") }, onError: (e: unknown) => toast.error((e as Error).message) })
  return (
    <Drawer open={!!id} onOpenChange={(o) => { if (!o) { setUpi(null); onClose() } }}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>Return</Drawer.Title></Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          {isLoading ? <Text size="small">Loading…</Text> : isError ? <Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text> : r ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge color="blue">{r.label}</StatusBadge>
                <StatusBadge color={RISK_COLOR[r.risk_level]}>{RISK_LABEL[r.risk_level]}</StatusBadge>
                <Link to={`/orders/${r.order_id}`} className="text-ui-fg-interactive text-sm">{r.order_id}</Link>
              </div>
              {r.risk_reasons?.length ? <Text size="small" className="text-ui-fg-subtle">Why: {r.risk_reasons.join(" · ")}</Text> : null}
              {r.items.map((i) => (
                <div key={i.id} className="flex flex-col gap-y-1 rounded-md border p-3">
                  <Text size="small" weight="plus">{i.quantity} × {i.title} · {rupees(i.amount)}</Text>
                  <Text size="small">{i.reason_label}{i.note ? ` · “${i.note}”` : ""}</Text>
                  {i.photo_ids.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {i.photo_ids.map((p) => (
                        <a key={p} href={`/admin/v1/returns/${r.id}/photos/${p}`} target="_blank" rel="noopener noreferrer">
                          <img src={`/admin/v1/returns/${r.id}/photos/${p}`} alt="Return photo" className="h-20 w-20 rounded object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {r.pickup_address && (
                <Text size="small">Pickup: {[r.pickup_address.first_name, r.pickup_address.last_name].filter(Boolean).join(" ")}, {[r.pickup_address.address_1, r.pickup_address.address_2, r.pickup_address.city, r.pickup_address.postal_code].filter(Boolean).join(", ")}{r.pickup_address.phone ? ` · ${r.pickup_address.phone}` : ""}</Text>
              )}
              <Text size="small">Refund to: {r.refund_method === "upi" ? `UPI ••••${r.upi_last4 ?? ""}` : "original payment method"}</Text>
              {r.status === "requested" && r.reply_by && <Text size="small">Waiting for the seller until {when(r.reply_by)}, then it comes to team review.</Text>}
              {r.seller_decision && <Text size="small">Seller {r.seller_decision}{r.seller_note ? `: “${r.seller_note}”` : ""}</Text>}
              {r.appeal_note && <Text size="small">The shopper asked us to look again: “{r.appeal_note}” Approve it, or close it to uphold the rejection.</Text>}
              {r.decision_note && <Text size="small" className="text-ui-fg-subtle">Note: {r.decision_note}</Text>}
              {r.refund && (
                <div className="flex flex-col gap-y-2 rounded-md border p-3">
                  <div className="flex items-center justify-between"><Text size="small">Refund {rupees(r.refund.amount)}</Text><StatusBadge color={REFUND_COLOR[r.refund.status]}>{REFUND_LABEL[r.refund.status]}</StatusBadge></div>
                  {r.refund.status === "pending_payout" && (
                    <>
                      {upi ? <Text size="small" className="font-mono">{upi}</Text> : <Button size="small" variant="secondary" onClick={() => revealUpi(r.refund!.id).then(setUpi).catch((e) => toast.error((e as Error).message))}>Show UPI ID</Button>}
                      <Input placeholder="Payout reference (UTR)" value={reference} onChange={(e) => setReference(e.target.value)} />
                      <Button size="small" disabled={reference.trim().length < 3} isLoading={paid.isPending} onClick={() => paid.mutate({ id: r.refund!.id, reference: reference.trim() }, done("Marked paid."))}>Mark paid</Button>
                    </>
                  )}
                </div>
              )}
              {r.moves.length > 0 && (
                <div className="flex flex-col gap-y-2 border-t pt-3">
                  <Text size="small" weight="plus">Next step</Text>
                  <Textarea placeholder="Reason (needed to reject, close, cancel or raise a claim; the shopper sees it for a rejection or an upheld one)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
                  <div className="flex flex-wrap gap-2">
                    {r.moves.map((to) => (
                      <Button key={to} size="small" variant={to === "rejected" || to === "cancelled" ? "danger" : "secondary"} disabled={NOTE_MOVES.includes(to) && !note.trim()} isLoading={move.isPending} onClick={() => move.mutate({ id: r.id, to, ...(note.trim() ? { note: note.trim() } : {}) }, done(`${MOVE_LABEL[to] ?? to}: done.`))}>
                        {MOVE_LABEL[to] ?? to}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              {r.history?.length ? <Text size="small" className="text-ui-fg-subtle">{r.history.map((h) => `${h.status.replace(/_/g, " ")} ${when(h.at)}`).join(" → ")}</Text> : null}
            </>
          ) : null}
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

/** /app/returns: every return with its risk flag (#45). Sellers answer requests blaming the item (#127); our team moves the rest. */
const ReturnsPage = () => {
  const [status, setStatus] = useState("all")
  const [risk, setRisk] = useState("all")
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const { data, isLoading, isError, error } = useReturns(status, risk, page * PAGE)
  const rows = data?.returns ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Returns</Heading>
        <Text size="small" className="text-ui-fg-subtle">Low-risk returns are approved at once, except damaged, wrong or not-as-shown items: the seller has 24 hours to answer those. Medium and high risk, and returns a seller rejected or didn't answer, wait in team review. Move each return as the courier and seller report back. Accepting (or raising a claim) refunds the shopper: online at once, cash on delivery as a UPI payout you mark paid.</Text>
      </div>
      <div className="flex flex-wrap gap-4 px-6 py-4">
        <Tabs value={risk} onValueChange={(v) => { setRisk(v); setPage(0) }}>
          <Tabs.List>{["all", "high", "medium", "low"].map((r) => <Tabs.Trigger key={r} value={r}>{r === "all" ? "Any risk" : RISK_LABEL[r as "low"]}</Tabs.Trigger>)}</Tabs.List>
        </Tabs>
        <select className="rounded border px-2 py-1 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0) }} aria-label="Status">
          {STATUSES.map((s) => <option key={s} value={s}>{s === "all" ? "Any status" : s.replace(/_/g, " ")}</option>)}
        </select>
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Loading returns…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">No returns here.</Text> : (
        <>
          <Table>
            <Table.Header><Table.Row><Table.HeaderCell>Asked</Table.HeaderCell><Table.HeaderCell>Package</Table.HeaderCell><Table.HeaderCell>Items</Table.HeaderCell><Table.HeaderCell>Status</Table.HeaderCell><Table.HeaderCell>Risk</Table.HeaderCell></Table.Row></Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.id} className="cursor-pointer" onClick={() => setOpen(r.id)}>
                  <Table.Cell>{when(r.created_at)}</Table.Cell>
                  <Table.Cell className="font-mono text-xs">{r.order_id}</Table.Cell>
                  <Table.Cell>{r.item_count}{r.refund_method === "upi" ? " · COD" : ""}</Table.Cell>
                  <Table.Cell>{r.status.replace(/_/g, " ")}</Table.Cell>
                  <Table.Cell className="max-w-[320px] whitespace-normal">
                    <StatusBadge color={RISK_COLOR[r.risk_level]}>{RISK_LABEL[r.risk_level]}</StatusBadge>
                    {r.risk_reasons?.length ? <span className="block text-xs text-ui-fg-subtle">{r.risk_reasons.join(" · ")}</span> : null}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          {count > PAGE && <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.ceil(count / PAGE)} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />}
        </>
      )}
      <ReturnDrawer id={open} onClose={() => setOpen(null)} />
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Returns", icon: ArrowPath })

export default ReturnsPage
