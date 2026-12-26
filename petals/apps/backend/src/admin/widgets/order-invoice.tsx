import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Text, toast } from "@medusajs/ui"
import { useIssueInvoice, useInvoice } from "../lib/invoices"

/**
 * GST invoice panel on a seller order (#90): the invoice issued in the
 * seller's name when the package shipped (number, date, totals, PDF), its
 * credit notes, and "Issue invoice now" if it couldn't be issued then
 * (e.g. the seller's GSTIN was missing). Issued invoices never change.
 */
const rupees = (n: number) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const OrderInvoice = ({ data }: DetailWidgetProps<AdminOrder>) => {
  const { data: panel, isLoading, isError, error } = useInvoice(data.id)
  const issue = useIssueInvoice(data.id)
  if (isLoading) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-subtle">Loading invoice…</Text></Container>
  if (isError) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text></Container>
  if (!panel) return null
  const inv = panel.invoice
  return (
    <Container className="flex flex-col gap-y-2 px-6 py-4">
      <Heading level="h2">GST invoice</Heading>
      {inv ? (
        <>
          <Text size="small">
            {inv.number} · {inv.invoice_date} · {rupees(inv.total)} (GST {rupees(inv.tax_total)})
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            Place of supply {inv.place_of_supply}
            {inv.buyer_gstin ? ` · Buyer GSTIN ${inv.buyer_gstin}` : ""}
          </Text>
          <a href={`/admin/v1/packages/${data.id}/invoice/file`} className="text-ui-fg-interactive self-start text-sm" target="_blank" rel="noopener noreferrer">
            Download PDF
          </a>
          {panel.credit_notes.map((c) => (
            <Text key={c.id} size="small" className="text-ui-fg-subtle">
              Credit note {c.number} · {c.note_date} · {rupees(c.total)} · {c.reason}
            </Text>
          ))}
        </>
      ) : panel.can_issue ? (
        <>
          <Text size="small" className="text-ui-fg-subtle">The package has shipped but has no invoice yet (the seller's GSTIN may be missing).</Text>
          <Button size="small" variant="secondary" className="self-start" isLoading={issue.isPending} onClick={() => issue.mutate(undefined, { onSuccess: () => toast.success("Invoice issued."), onError: (e) => toast.error((e as Error).message) })}>
            Issue invoice now
          </Button>
        </>
      ) : (
        <Text size="small" className="text-ui-fg-subtle">Issued in the seller's name when they print it for the box, or when the package ships.</Text>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.after" })

export default OrderInvoice
