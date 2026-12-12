import { Button, Heading, StatusBadge, Text, Textarea, Label, toast } from "@medusajs/ui"
import { useState } from "react"
import { DECISION_LABEL, STATUS_COLOR, STATUS_LABEL, formatDate, useDecision, useListing } from "../lib/listings"

/**
 * Status, actions and history for one product. Used in the review queue
 * drawer and on the product page. Approve is one click; sending back needs
 * a reason, which the seller sees.
 */
export const ReviewPanel = ({ productId, onDone }: { productId: string; onDone?: () => void }) => {
  const { data, isLoading, isError, error } = useListing(productId)
  const decide = useDecision(productId)
  const [sendingBack, setSendingBack] = useState(false)
  const [reason, setReason] = useState("")

  if (isLoading) return <Text size="small" className="text-ui-fg-subtle">Loading review status…</Text>
  if (isError) return <Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text>
  const listing = data?.listing
  if (!listing) return <Text size="small" className="text-ui-fg-subtle">This product has no review record yet.</Text>

  const run = (action: "approve" | "send_back" | "deactivate", r?: string) =>
    decide.mutate(
      { action, reason: r },
      {
        onSuccess: (res) => {
          toast.success(`Now ${STATUS_LABEL[res.listing.status].toLowerCase()}.`)
          setSendingBack(false)
          setReason("")
          onDone?.()
        },
        onError: (e) => toast.error((e as Error).message),
      }
    )

  const canApprove = listing.status === "pending"
  const canSendBack = listing.status === "pending" || listing.status === "live"
  const canDeactivate = listing.status === "pending" || listing.status === "live"

  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex items-center justify-between gap-x-2">
        <StatusBadge color={STATUS_COLOR[listing.status]}>{STATUS_LABEL[listing.status]}</StatusBadge>
        <Text size="small" className="text-ui-fg-subtle">
          {listing.submitted_at ? `Sent for review ${formatDate(listing.submitted_at)}` : "Not sent for review"}
        </Text>
      </div>
      {listing.status === "sent_back" && listing.sent_back_reason && (
        <Text size="small">Reason given to the seller: {listing.sent_back_reason}</Text>
      )}

      {(canApprove || canSendBack) && !sendingBack && (
        <div className="flex flex-wrap gap-2">
          {canApprove && (
            <Button size="small" isLoading={decide.isPending} onClick={() => run("approve")}>
              Approve
            </Button>
          )}
          {canSendBack && (
            <Button size="small" variant="secondary" disabled={decide.isPending} onClick={() => setSendingBack(true)}>
              Send back
            </Button>
          )}
          {canDeactivate && (
            <Button size="small" variant="transparent" disabled={decide.isPending} onClick={() => run("deactivate")}>
              Deactivate
            </Button>
          )}
        </div>
      )}

      {sendingBack && (
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="sbm-send-back-reason" size="small">
            What should the seller fix?
          </Label>
          <Textarea
            id="sbm-send-back-reason"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: the photos are too dark; please reshoot on a plain background."
          />
          <div className="flex gap-2">
            <Button size="small" variant="danger" isLoading={decide.isPending} disabled={!reason.trim()} onClick={() => run("send_back", reason)}>
              Send back to seller
            </Button>
            <Button size="small" variant="secondary" onClick={() => setSendingBack(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-y-2">
        <Heading level="h3">History</Heading>
        {listing.reviews.length === 0 ? (
          <Text size="small" className="text-ui-fg-subtle">No decisions yet.</Text>
        ) : (
          <ol className="flex flex-col gap-y-2">
            {listing.reviews.map((r) => (
              <li key={r.id} className="border-ui-border-base border-b pb-2">
                <Text size="small" weight="plus">
                  {DECISION_LABEL[r.decision] ?? r.decision}
                </Text>
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {formatDate(r.at)} · by {r.actor_type === "system" ? "the system" : r.actor_type}
                </Text>
                {r.reason && r.decision !== "price_change" && <Text size="small">{r.reason}</Text>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  )
}
