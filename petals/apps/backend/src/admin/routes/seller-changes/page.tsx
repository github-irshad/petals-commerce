import { defineRouteConfig } from "@medusajs/admin-sdk"
import { PencilSquare } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, StatusBadge, Table, Tabs, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { KIND_LABEL, PAGE, useDecideSellerChange, useSellerChange, useSellerChanges } from "../../lib/seller-changes"

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
const STATUSES = ["pending", "approved", "rejected", "cancelled"]
const FIELD: Record<string, string> = { account_holder: "Account holder", account_number: "Account number", ifsc: "IFSC", legal_name: "Legal name", display_name: "Name on invoices", city: "City", state: "State", gstin: "GSTIN" }

/** One request: old and new side by side, then approve or refuse. */
const ChangeDrawer = ({ id, onClose }: { id: string | null; onClose: () => void }) => {
  const { data: c, isLoading, isError, error } = useSellerChange(id)
  const decide = useDecideSellerChange()
  const [note, setNote] = useState("")
  const close = () => {
    setNote("")
    onClose()
  }
  const act = (action: "approve" | "reject") =>
    decide.mutate({ id: id!, action, ...(action === "reject" ? { note: note.trim() } : {}) }, { onSuccess: () => { toast.success(action === "approve" ? "Approved." : "Refused. The seller sees why."); close() }, onError: (e) => toast.error((e as Error).message) })
  return (
    <Drawer open={!!id} onOpenChange={(o) => !o && close()}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>{c ? `${KIND_LABEL[c.kind]} · ${c.seller?.display_name ?? ""}` : "Request"}</Drawer.Title></Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          {isLoading ? <Text size="small">Loading…</Text> : isError ? <Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text> : c ? (
            <>
              {c.owner && <Text size="small">Owner: {[c.owner.name, c.owner.email, c.owner.phone].filter(Boolean).join(" · ")}</Text>}
              {c.asked && (
                <Table>
                  <Table.Header><Table.Row><Table.HeaderCell /><Table.HeaderCell>Now</Table.HeaderCell><Table.HeaderCell>Asked for</Table.HeaderCell></Table.Row></Table.Header>
                  <Table.Body>
                    {Object.keys(c.asked).map((k) => (
                      <Table.Row key={k}>
                        <Table.Cell>{FIELD[k] ?? k}</Table.Cell>
                        <Table.Cell className="whitespace-normal">{c.current?.[k] ?? "–"}</Table.Cell>
                        <Table.Cell className={`whitespace-normal ${c.current?.[k] !== c.asked![k] ? "font-medium" : "text-ui-fg-subtle"}`}>{c.asked![k] ?? "–"}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              )}
              {c.kind === "bank" && <Text size="small" className="text-ui-fg-subtle">Call the owner on the number above, not one sent with the request, and confirm the account before approving.{c.payouts_held_until ? ` No payouts before ${when(c.payouts_held_until)}, even if you approve now.` : ""}</Text>}
              {c.kind === "business" && <Text size="small" className="text-ui-fg-subtle">Check the GSTIN, legal name and state on the GST portal. New invoices use them as soon as you approve.</Text>}
              {c.kind === "close" && (
                <>
                  {c.details.reason && <Text size="small">Reason: “{c.details.reason}”</Text>}
                  <Text size="small" className="text-ui-fg-subtle">Approve only when every payout to this seller is settled. The seller can't sign in to Seller Centre afterwards; orders and invoices are kept.</Text>
                  {c.closing_blockers.map((b) => <Text key={b.text} size="small" className="text-ui-fg-error">Still open: {b.text}</Text>)}
                </>
              )}
              {c.status === "pending" ? (
                <div className="flex flex-col gap-y-2 border-t pt-3">
                  <Textarea placeholder="Reason (needed to refuse; the seller sees it)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
                  <div className="flex gap-2">
                    <Button size="small" isLoading={decide.isPending} disabled={c.closing_blockers.length > 0} onClick={() => act("approve")}>Approve</Button>
                    <Button size="small" variant="danger" isLoading={decide.isPending} disabled={!note.trim()} onClick={() => act("reject")}>Refuse</Button>
                  </div>
                </div>
              ) : <Text size="small">{c.status}{c.decided_at ? ` ${when(c.decided_at)}` : ""}{c.decision_note ? `: ${c.decision_note}` : ""}</Text>}
            </>
          ) : null}
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

/** /app/seller-changes: bank, business and close-account requests from sellers (#131). */
const SellerChangesPage = () => {
  const [status, setStatus] = useState("pending")
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const { data, isLoading, isError, error } = useSellerChanges(status, page * PAGE)
  const rows = data?.changes ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Seller changes</Heading>
        <Text size="small" className="text-ui-fg-subtle">New bank accounts, business details and closing requests from approved sellers. Nothing changes until you approve. Payouts are on hold while a bank change waits, and for at least 24 hours after it was asked for.</Text>
      </div>
      <div className="px-6 py-4">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(0) }}>
          <Tabs.List>{STATUSES.map((s) => <Tabs.Trigger key={s} value={s}>{s === "pending" ? "To check" : s === "rejected" ? "Refused" : s[0].toUpperCase() + s.slice(1)}</Tabs.Trigger>)}</Tabs.List>
        </Tabs>
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Loading requests…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">Nothing here.</Text> : (
        <>
          <Table>
            <Table.Header><Table.Row><Table.HeaderCell>Asked</Table.HeaderCell><Table.HeaderCell>Seller</Table.HeaderCell><Table.HeaderCell>Change</Table.HeaderCell></Table.Row></Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.id} className="cursor-pointer" onClick={() => setOpen(r.id)}>
                  <Table.Cell>{when(r.requested_at)}</Table.Cell>
                  <Table.Cell>{r.seller?.display_name ?? "–"}</Table.Cell>
                  <Table.Cell><StatusBadge color={r.kind === "bank" ? "orange" : r.kind === "close" ? "red" : "blue"}>{KIND_LABEL[r.kind]}</StatusBadge></Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          {count > PAGE && <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.ceil(count / PAGE)} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />}
        </>
      )}
      <ChangeDrawer id={open} onClose={() => setOpen(null)} />
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Seller changes", icon: PencilSquare })

export default SellerChangesPage
