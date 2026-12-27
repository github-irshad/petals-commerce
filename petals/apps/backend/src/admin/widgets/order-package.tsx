import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Label, Select, StatusBadge, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { ADMIN_CANCEL_REASONS, REFUND_COLOR, REFUND_LABEL, breakdownText, rupees, useCancelPackage, useDecideCancellation, usePackage, useRetryRefund } from "../lib/order-care"

const CANCELLED_BY = { shopper: "the shopper", admin: "our team", seller: "the seller", system: "the system" }

/**
 * Package panel on a seller order (#44): its share of the payment, cancel it
 * (placed, or packed and not picked up), decide a shopper's cancel request,
 * and its refunds. Medusa's own Cancel order is blocked on grouped orders.
 */
const OrderPackage = ({ data }: DetailWidgetProps<AdminOrder>) => {
  const { data: pkg, isLoading, isError, error } = usePackage(data.id)
  const cancel = useCancelPackage(data.id)
  const decide = useDecideCancellation()
  const retry = useRetryRefund()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("seller_cannot_fulfil")
  const [note, setNote] = useState("")
  const [rejectNote, setRejectNote] = useState("")

  if (isLoading) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-subtle">Loading package…</Text></Container>
  if (isError) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text></Container>
  if (!pkg) return null
  const request = pkg.cancellations.find((c) => c.status === "requested")
  const done = (msg: string) => ({ onSuccess: () => toast.success(msg), onError: (e: unknown) => toast.error((e as Error).message) })

  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Package</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Share of payment {rupees(pkg.allocation)}{pkg.cod ? " · cash on delivery" : ""}
        </Text>
      </div>
      <Text size="small">Status: {pkg.status}</Text>

      {request && (
        <div className="flex flex-col gap-y-2 rounded-md border p-3">
          <Text size="small" weight="plus">The shopper asked to cancel ({request.reason_label})</Text>
          {request.note && <Text size="small" className="text-ui-fg-subtle">“{request.note}”</Text>}
          <Text size="small" className="text-ui-fg-subtle">Approve only if the courier hasn't picked it up. Approving cancels the fulfilment and refunds the package in full.</Text>
          <Textarea placeholder="Why it can't be cancelled (the shopper sees this)" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} maxLength={300} />
          <div className="flex gap-2">
            <Button size="small" isLoading={decide.isPending} onClick={() => decide.mutate({ id: request.id, decision: "approve" }, done("Package cancelled."))}>Approve</Button>
            <Button size="small" variant="secondary" disabled={!rejectNote.trim() || decide.isPending} onClick={() => decide.mutate({ id: request.id, decision: "reject", note: rejectNote.trim() }, done("Request refused."))}>Refuse</Button>
          </div>
        </div>
      )}

      {pkg.cancellable && !request && !open && (
        <Button size="small" variant="danger" className="self-start" onClick={() => setOpen(true)}>Cancel package</Button>
      )}
      {open && (
        <div className="flex flex-col gap-y-2 rounded-md border p-3">
          <Label size="small" weight="plus">Why is it cancelled?</Label>
          <Select value={reason} onValueChange={setReason}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              {ADMIN_CANCEL_REASONS.map(([v, l]) => <Select.Item key={v} value={v}>{l}</Select.Item>)}
            </Select.Content>
          </Select>
          <Textarea placeholder={reason === "other" ? "Say what happened (required)" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          <Text size="small" className="text-ui-fg-subtle">{pkg.cod ? "Cash on delivery: nothing was paid, nothing to refund." : `The shopper gets ${rupees(pkg.allocation)} back to the original payment.`}</Text>
          <div className="flex gap-2">
            <Button size="small" variant="danger" isLoading={cancel.isPending} disabled={reason === "other" && !note.trim()} onClick={() => cancel.mutate({ reason, ...(note.trim() ? { note: note.trim() } : {}) }, { ...done("Package cancelled."), onSettled: () => setOpen(false) })}>
              Cancel package
            </Button>
            <Button size="small" variant="secondary" onClick={() => setOpen(false)}>Keep it</Button>
          </div>
        </div>
      )}

      {pkg.cancellations.filter((c) => c.status !== "requested").map((c) => (
        <Text key={c.id} size="small" className="text-ui-fg-subtle">
          {c.status === "cancelled" ? "Cancelled" : "Cancel request refused"} by {CANCELLED_BY[c.requested_by]} · {c.reason_label}
          {c.decision_note ? ` · ${c.decision_note}` : ""}
        </Text>
      ))}

      {pkg.refunds.length > 0 && (
        <div className="flex flex-col gap-y-2 border-t pt-3">
          <Text size="small" weight="plus">Refunds</Text>
          {pkg.refunds.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2">
              <Text size="small">
                {r.kind === "cancellation" ? "Cancellation" : "Return"} · {rupees(r.amount)}{r.method === "upi" && r.upi_last4 ? ` · UPI ••••${r.upi_last4}` : ""}
                {r.breakdown ? <span className="block text-ui-fg-subtle">{breakdownText(r.breakdown)}</span> : null}
                {r.error ? <span className="block text-ui-fg-error">{r.error}</span> : null}
              </Text>
              <div className="flex items-center gap-2">
                <StatusBadge color={REFUND_COLOR[r.status]}>{REFUND_LABEL[r.status]}</StatusBadge>
                {r.status === "failed" && r.method === "original" && (
                  <Button size="small" variant="secondary" isLoading={retry.isPending} onClick={() => retry.mutate(r.id, done("Refund sent again."))}>Try again</Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.after" })

export default OrderPackage
