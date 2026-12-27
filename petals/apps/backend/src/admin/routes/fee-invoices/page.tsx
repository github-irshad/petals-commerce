import { defineRouteConfig } from "@medusajs/admin-sdk"
import { DocumentText } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Input, Label, Table, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { SellerSelect } from "../../components/seller-select"
import { useCreditFees, useFeeDocuments, type FeeDocument } from "../../lib/fee-documents"
import { inr, readAmount } from "../../lib/money-rules"
import { PAGE } from "../../lib/payouts"

/** Gives back part of an invoice: a credit note, and the money on the seller's next payout. */
const CreditDrawer = ({ invoice, onClose }: { invoice: FeeDocument; onClose: () => void }) => {
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")
  const [key] = useState(() => crypto.randomUUID())
  const credit = useCreditFees()
  const value = readAmount(amount, invoice.taxable_value)
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>Credit {invoice.number}</Drawer.Title></Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">The invoice stays as it is. The seller gets a credit note, and the amount with its GST on their next payout.</Text>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="credit-amount">Fees to give back, before GST (₹)</Label>
            <Input id="credit-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Text size="xsmall" className="text-ui-fg-subtle">Up to {inr(invoice.taxable_value)}, less what was credited before.</Text>
          </div>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="credit-reason">Reason (printed on the credit note)</Label>
            <Input id="credit-reason" maxLength={100} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button size="small" isLoading={credit.isPending} disabled={!value || !reason.trim()} onClick={() => credit.mutate({ id: invoice.id, amount: value!, reason: reason.trim(), idempotency_key: key }, { onSuccess: () => { toast.success("Credit note issued."); onClose() }, onError: (e) => toast.error((e as Error).message) })}>
            Issue credit note
          </Button>
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

/** /app/fee-invoices: our GST invoices to sellers for their monthly fees (#123). */
const FeeInvoicesPage = () => {
  const [seller, setSeller] = useState("")
  const [page, setPage] = useState(0)
  const [crediting, setCrediting] = useState<FeeDocument | null>(null)
  const { data, isLoading, isError, error } = useFeeDocuments(seller, page * PAGE)
  const rows = data?.documents ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex max-w-2xl flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Fee invoices</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Made on the 1st for the month before, from the fees on each seller&apos;s ledger. None are made until our GSTIN, legal name and address are set on the server; the months that waited follow then. An invoice never changes; correct it with a credit note.
        </Text>
      </div>
      <div className="flex flex-wrap items-end gap-3 px-6 py-4">
        <SellerSelect value={seller} onChange={(id) => { setSeller(id); setPage(0) }} />
        {seller && <Button size="small" variant="secondary" onClick={() => { setSeller(""); setPage(0) }}>All sellers</Button>}
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Loading invoices…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">No fee invoices yet.</Text> : (
        <>
          <Table>
            <Table.Header><Table.Row>{["Number", "Fees of", "Date", "Before GST", "GST", "Total", ""].map((h) => <Table.HeaderCell key={h}>{h}</Table.HeaderCell>)}</Table.Row></Table.Header>
            <Table.Body>
              {rows.map((d) => (
                <Table.Row key={d.id}>
                  <Table.Cell>{d.number}{d.type === "credit_note" ? <span className="block text-ui-fg-subtle">Credit note</span> : null}</Table.Cell>
                  <Table.Cell>{d.month}</Table.Cell>
                  <Table.Cell>{d.date}</Table.Cell>
                  <Table.Cell>{inr(d.taxable_value)}</Table.Cell>
                  <Table.Cell>{inr(d.tax_total)}</Table.Cell>
                  <Table.Cell>{inr(d.total)}</Table.Cell>
                  <Table.Cell>
                    <span className="flex items-center gap-3">
                      <a className="text-ui-fg-interactive" href={`/admin/v1/fee-documents/${d.id}/pdf`} aria-label={`Download ${d.number}, PDF`}>PDF</a>
                      {d.type === "invoice" && <Button size="small" variant="transparent" aria-label={`Credit ${d.number}`} onClick={() => setCrediting(d)}>Credit</Button>}
                    </span>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.max(1, Math.ceil(count / PAGE))} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />
        </>
      )}
      {crediting && <CreditDrawer invoice={crediting} onClose={() => setCrediting(null)} />}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Fee invoices", icon: DocumentText })

export default FeeInvoicesPage
