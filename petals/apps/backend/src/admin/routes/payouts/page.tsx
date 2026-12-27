import { defineRouteConfig } from "@medusajs/admin-sdk"
import { CurrencyDollar } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Input, Label, StatusBadge, Table, Tabs, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { SellerSelect } from "../../components/seller-select"
import { inr } from "../../lib/money-rules"
import { HOLD_LABEL, PAGE, PAYOUT_COLOR, PAYOUT_LABEL, useAddAdjustment, useMovePayout, usePayouts, useRunPayouts, type AdminPayout, type PayoutMove, type PayoutStatus } from "../../lib/payouts"

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
const failed = (e: unknown) => toast.error((e as Error).message)

/** One payout: its sums, the statement, and recording what happened to it. */
const PayoutDrawer = ({ payout: p, onClose }: { payout: AdminPayout; onClose: () => void }) => {
  const [text, setText] = useState("")
  const move = useMovePayout()
  const go = (m: PayoutMove) => move.mutate({ id: p.id, move: m }, { onSuccess: () => { toast.success("Saved."); onClose() }, onError: failed })
  const can = (s: PayoutStatus) => p.moves.includes(s)
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>{p.seller.name ?? p.seller.id} · {day(p.day)}</Drawer.Title></Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Table>
            <Table.Body>
              {([["Sales, less returned items", p.sales], ["Our fees, GST included", p.fees], ["TCS, couriers and adjustments", p.other], ["To pay the seller", p.amount]] as const).map(([label, n]) => (
                <Table.Row key={label}><Table.Cell>{label}</Table.Cell><Table.Cell className="text-right">{inr(n)}</Table.Cell></Table.Row>
              ))}
            </Table.Body>
          </Table>
          <Text size="small">{p.orders} order(s), to the bank account ending {p.bank_last4}. <a className="text-ui-fg-interactive" href={`/admin/v1/payouts/${p.id}/statement`}>Download the statement (CSV)</a></Text>
          {p.seller.hold && <Text size="small" className="text-ui-fg-error">On hold: {HOLD_LABEL[p.seller.hold].toLowerCase()}. Don&apos;t pay this yet.</Text>}
          {p.reference && <Text size="small">Bank reference: {p.reference}</Text>}
          {p.note && <Text size="small">{p.note}</Text>}
          {p.moves.length > 0 && (
            <div className="flex flex-col gap-y-3 border-t pt-3">
              {can("scheduled") && <Button size="small" isLoading={move.isPending} onClick={() => go({ to: "scheduled" })}>Schedule it again</Button>}
              {can("paid") && (
                <>
                  <Text size="small" className="text-ui-fg-subtle">Pay by bank transfer first, then record it here. This page doesn&apos;t move money.</Text>
                  <Label size="small" htmlFor="payout-text">Bank reference (UTR), or why it failed</Label>
                  <Input id="payout-text" size="small" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    <Button size="small" isLoading={move.isPending} disabled={!text.trim()} onClick={() => go({ to: "paid", reference: text.trim() })}>Mark paid</Button>
                    {can("processing") && <Button size="small" variant="secondary" isLoading={move.isPending} onClick={() => go({ to: "processing" })}>Mark sent</Button>}
                    <Button size="small" variant="danger" isLoading={move.isPending} disabled={!text.trim()} onClick={() => go({ to: "failed", note: text.trim() })}>Mark failed</Button>
                  </div>
                </>
              )}
            </div>
          )}
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

const AdjustmentDrawer = ({ onClose }: { onClose: () => void }) => {
  const [seller, setSeller] = useState("")
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const [key] = useState(() => crypto.randomUUID())
  const add = useAddAdjustment()
  const value = /^-?\d+(\.\d{1,2})?$/.test(amount.trim()) ? Number(amount) : 0
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>Adjust a seller&apos;s balance</Drawer.Title></Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">For a claim we accepted, or a correction. It joins their next payout and can&apos;t be deleted: to undo it, add the opposite amount.</Text>
          <SellerSelect value={seller} onChange={setSeller} />
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="adj-amount">Amount (₹)</Label>
            <Input id="adj-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Text size="xsmall" className="text-ui-fg-subtle">With a minus sign it is taken off.</Text>
          </div>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="adj-note">Reason (the seller sees it on the statement)</Label>
            <Input id="adj-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button size="small" isLoading={add.isPending} disabled={!seller || !value || !note.trim()} onClick={() => add.mutate({ seller_id: seller, amount: value, note: note.trim(), idempotency_key: key }, { onSuccess: () => { toast.success("Added to their next payout."); onClose() }, onError: failed })}>
            Add
          </Button>
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

/** /app/payouts: what each seller is paid, and recording that it was (#121). */
const PayoutsPage = () => {
  const [status, setStatus] = useState("scheduled")
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<AdminPayout | null>(null)
  const [adjusting, setAdjusting] = useState(false)
  const { data, isLoading, isError, error } = usePayouts(status, page * PAGE)
  const run = useRunPayouts()
  const rows = data?.payouts ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
        <div className="flex max-w-2xl flex-col gap-y-1">
          <Heading level="h1">Seller payouts</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Every night, orders past their return window go into one payout per seller. This page keeps the records and doesn&apos;t move money.
          </Text>
        </div>
        <div className="flex gap-2">
          <Button size="small" variant="secondary" onClick={() => setAdjusting(true)}>Adjust a balance</Button>
          <Button size="small" variant="secondary" isLoading={run.isPending} onClick={() => run.mutate(undefined, { onSuccess: ({ run: r }) => toast.success(`${r.settled} order(s) settled, ${r.payouts} payout(s) made, ${r.held} seller(s) on hold.`), onError: failed })}>Run now</Button>
        </div>
      </div>
      <div className="px-6 py-4">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(0) }}>
          <Tabs.List>{["scheduled", "processing", "failed", "paid", "all"].map((s) => <Tabs.Trigger key={s} value={s}>{s === "all" ? "All" : PAYOUT_LABEL[s as PayoutStatus]}</Tabs.Trigger>)}</Tabs.List>
        </Tabs>
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Loading payouts…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">No payouts here.</Text> : (
        <>
          <Table>
            <Table.Header><Table.Row>{["Day", "Seller", "Orders", "Sales", "Fees", "Other", "To pay", "Status", ""].map((h) => <Table.HeaderCell key={h}>{h}</Table.HeaderCell>)}</Table.Row></Table.Header>
            <Table.Body>
              {rows.map((p) => (
                <Table.Row key={p.id}>
                  <Table.Cell>{day(p.day)}</Table.Cell>
                  <Table.Cell>{p.seller.name ?? p.seller.id}{p.seller.hold && p.status !== "paid" ? <span className="block text-ui-fg-error">{HOLD_LABEL[p.seller.hold]}</span> : null}</Table.Cell>
                  <Table.Cell>{p.orders}</Table.Cell>
                  <Table.Cell>{inr(p.sales)}</Table.Cell>
                  <Table.Cell>{inr(p.fees)}</Table.Cell>
                  <Table.Cell>{inr(p.other)}</Table.Cell>
                  <Table.Cell className="font-medium">{inr(p.amount)}</Table.Cell>
                  <Table.Cell><StatusBadge color={PAYOUT_COLOR[p.status]}>{PAYOUT_LABEL[p.status]}</StatusBadge></Table.Cell>
                  <Table.Cell><Button size="small" variant="transparent" aria-label={`Open the payout to ${p.seller.name ?? p.seller.id} of ${day(p.day)}`} onClick={() => setOpen(p)}>Open</Button></Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.max(1, Math.ceil(count / PAGE))} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />
        </>
      )}
      {open && <PayoutDrawer payout={open} onClose={() => setOpen(null)} />}
      {adjusting && <AdjustmentDrawer onClose={() => setAdjusting(false)} />}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Seller payouts", icon: CurrencyDollar })

export default PayoutsPage
