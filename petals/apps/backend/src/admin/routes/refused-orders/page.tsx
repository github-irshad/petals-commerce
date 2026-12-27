import { defineRouteConfig } from "@medusajs/admin-sdk"
import { XCircle } from "@medusajs/icons"
import { Button, Container, FocusModal, Heading, Label, StatusBadge, Table, Tabs, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { Link } from "react-router-dom"
import { PAGE, REFUSAL_COLOR, REFUSAL_LABEL, rupees, useRefusals, useWaiveRefusal, type RefusalRow } from "../../lib/order-care"

const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })

function WaiveModal({ row, onClose }: { row: RefusalRow; onClose: () => void }) {
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const waive = useWaiveRefusal()
  const submit = () => {
    if (note.trim().length < 3) return setError("Say why, for our records.")
    waive.mutate(
      { id: row.id, note: note.trim() },
      {
        onSuccess: () => {
          toast.success("Waived. The shopper won't be charged.")
          onClose()
        },
        onError: (e) => setError((e as Error).message),
      }
    )
  }
  return (
    <FocusModal open onOpenChange={(open) => !open && onClose()}>
      <FocusModal.Content>
        <FocusModal.Header />
        <FocusModal.Body className="mx-auto flex w-full max-w-lg flex-col gap-y-4 py-12">
          <FocusModal.Title>Waive {rupees(row.amount)} for order #{row.order_number}?</FocusModal.Title>
          <FocusModal.Description>The shopper won&apos;t be charged on their next order. The cost stays shared: {rupees(row.seller_share)} is the seller&apos;s. This can&apos;t be undone.</FocusModal.Description>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="waive-note">Why (only for our team)</Label>
            <Textarea id="waive-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && <Text size="small" role="alert" className="text-ui-fg-error">{error}</Text>}
          <div className="flex gap-2">
            <Button size="small" onClick={submit} isLoading={waive.isPending}>Waive</Button>
            <Button size="small" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </FocusModal.Body>
      </FocusModal.Content>
    </FocusModal>
  )
}

/** /app/refused-orders: what refused cash on delivery packages cost, and who has paid it (#271). */
const RefusedOrdersPage = () => {
  const [status, setStatus] = useState("all")
  const [page, setPage] = useState(0)
  const [waiving, setWaiving] = useState<RefusalRow | null>(null)
  const { data, isLoading, isError, error } = useRefusals(status, page * PAGE)
  const rows = data?.charges ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex max-w-3xl flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Refused orders</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          What each refused cash on delivery package cost in couriers. We share it with the seller. Whether it goes on the shopper&apos;s next order is a switch in <Link to="/money-rules" className="text-ui-fg-interactive">Money rules</Link>; once they pay, the seller gets their part back.
        </Text>
      </div>
      <div className="px-6 py-4">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(0) }}>
          <Tabs.List>
            {["all", "owed", "paid", "waived", "not_charged"].map((s) => (
              <Tabs.Trigger key={s} value={s}>{s === "all" ? "All" : REFUSAL_LABEL[s as RefusalRow["status"]]}</Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs>
      </div>
      {isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading…</Text>
      ) : isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text>
      ) : !rows.length ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">No refused orders here.</Text>
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Date</Table.HeaderCell>
              <Table.HeaderCell>Order</Table.HeaderCell>
              <Table.HeaderCell>Shopper</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Courier cost</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Seller&apos;s part</Table.HeaderCell>
              <Table.HeaderCell>Status</Table.HeaderCell>
              <Table.HeaderCell />
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((r) => (
              <Table.Row key={r.id}>
                <Table.Cell>{when(r.created_at)}</Table.Cell>
                <Table.Cell><Link to={`/orders/${r.order_id}`} className="text-ui-fg-interactive">#{r.order_number}</Link></Table.Cell>
                <Table.Cell>{r.customer_id ? <Link to={`/customers/${r.customer_id}`} className="text-ui-fg-interactive">View</Link> : "Deleted account"}</Table.Cell>
                <Table.Cell className="text-right">{rupees(r.amount)}</Table.Cell>
                <Table.Cell className="text-right">{rupees(r.seller_share)}</Table.Cell>
                <Table.Cell>
                  <StatusBadge color={REFUSAL_COLOR[r.status]}>{REFUSAL_LABEL[r.status]}</StatusBadge>
                  {r.note ? <span className="block max-w-[280px] whitespace-normal text-ui-fg-subtle">{r.note}</span> : null}
                </Table.Cell>
                <Table.Cell className="text-right">{r.status === "owed" && <Button size="small" variant="transparent" onClick={() => setWaiving(r)}>Waive</Button>}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}
      {count > PAGE && (
        <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.ceil(count / PAGE)} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />
      )}
      {waiving && <WaiveModal row={waiving} onClose={() => setWaiving(null)} />}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Refused orders", icon: XCircle })

export default RefusedOrdersPage
