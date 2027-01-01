import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Input, Label, Select, StatusBadge, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { NDR_REASONS, STATUS_LABEL, STEP_LABEL, useBooking, useShipment, useShipmentStep, useShipPackage, type ManualStep, type ShipmentStatus } from "../lib/shipping"

/**
 * Shipping panel on a seller order (#91): our team enters the courier, AWB
 * and tracking link to mark the package shipped (manual provider), then
 * moves the delivery steps by hand. Only the next allowed steps are offered
 * (docs/lifecycles.md §2); the server checks them again. Event log below.
 */
const COLOR: Partial<Record<ShipmentStatus, "green" | "orange" | "red" | "blue" | "grey">> = {
  shipped: "blue",
  out_for_delivery: "blue",
  delivered: "green",
  delivery_failed: "orange",
  rto: "orange",
  rto_delivered: "grey",
  lost_or_damaged: "red",
  cancelled: "red",
}
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })

const OrderShipping = ({ data }: DetailWidgetProps<AdminOrder>) => {
  const { data: panel, isLoading, isError, error } = useShipment(data.id)
  const ship = useShipPackage(data.id)
  const step = useShipmentStep(data.id)
  const booking = useBooking(data.id)
  const [form, setForm] = useState({ courier_name: "", awb: "", tracking_url: "", note: "" })
  const [ndr, setNdr] = useState("not_home")
  const [note, setNote] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  const [pending, setPending] = useState<ManualStep | null>(null)

  if (isLoading) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-subtle">Loading shipping…</Text></Container>
  if (isError) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text></Container>
  // Not a package (an ungrouped order or a multi-seller checkout record): nothing to ship here.
  if (!panel) return null
  const done = (msg: string) => ({ onSuccess: () => { toast.success(msg); setPending(null); setNote("") }, onError: (e: unknown) => toast.error((e as Error).message) })
  const booked = !!panel.shipment && panel.status === "ready_to_ship" && !panel.shipment.booking_cancelled_at
  const canShip = panel.next_steps.includes("picked_up") && !booked
  const later = panel.next_steps.filter((s): s is Exclude<ManualStep, "picked_up"> => s !== "picked_up")
  const s = panel.shipment
  const p = panel.packing
  const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "")
  // The server checks this again (lib/shipping/pincode-rules.ts).
  const avoided = panel.avoid_couriers.find((a) => plain(form.courier_name).includes(plain(a.courier)))

  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Shipping</Heading>
        {panel.status && <StatusBadge color={COLOR[panel.status] ?? "grey"}>{STATUS_LABEL[panel.status]}</StatusBadge>}
      </div>

      {s && (
        <Text size="small">
          {s.courier_name} · AWB {s.awb}{s.booking_cancelled_at ? " (cancelled)" : ""}
          {s.tracking_url && (
            <>
              {" · "}
              <a href={s.tracking_url} target="_blank" rel="noopener noreferrer" className="text-ui-fg-interactive">Track</a>
            </>
          )}
          {s.attempts > 0 ? ` · ${s.attempts} failed ${s.attempts === 1 ? "attempt" : "attempts"}` : ""}
        </Text>
      )}

      {s?.attention_label && !s.booking_cancelled_at && <Text size="small" weight="plus" className="text-ui-fg-error">Needs you: {s.attention_label}.</Text>}

      {p && (
        <Text size="small">
          Box {p.length_cm} × {p.width_cm} × {p.height_cm} cm, {p.weight_g} g (charged as {p.chargeable_g} g) · {p.method === "self_ship" ? "The seller ships it with their own courier and adds the tracking." : "Ships with our courier."}
        </Text>
      )}

      {panel.book_with.map((b) => (
        <div key={b.id} className="flex flex-col gap-y-2 rounded-md border p-3">
          <Text size="small" className="text-ui-fg-subtle">The seller chooses the courier in Seller Centre. You can book the cheapest one for them here. Tracking then updates by itself.</Text>
          <Button size="small" className="self-start" isLoading={booking.isPending} onClick={() => booking.mutate(b.id, done("Courier booked."))}>Book courier with {b.name}</Button>
        </div>
      ))}

      {booked && (
        <div className="flex flex-col gap-y-2 rounded-md border p-3">
          <Text size="small" className="text-ui-fg-subtle">Courier booked, waiting for pickup. It moves to Shipped when the courier scans it.</Text>
          <div className="flex flex-wrap gap-2">
            {panel.can_cancel_booking && <Button size="small" variant="secondary" isLoading={booking.isPending} onClick={() => booking.mutate(null, done("Courier cancelled."))}>Cancel courier</Button>}
            {s?.tracking_url && <Button size="small" variant="secondary" isLoading={ship.isPending} onClick={() => ship.mutate({ courier_name: s.courier_name, awb: s.awb, tracking_url: s.tracking_url! }, done("Package marked shipped."))}>Mark shipped by hand</Button>}
          </div>
        </div>
      )}

      {canShip && (
        <div className="flex flex-col gap-y-2 rounded-md border p-3">
          <Text size="small" weight="plus">Mark shipped</Text>
          <Text size="small" className="text-ui-fg-subtle">When the courier has picked it up. The shopper gets an email that it has shipped.</Text>
          {panel.avoid_couriers.length > 0 && (
            <Text size="small" className="text-ui-fg-error">
              Don&apos;t book for {panel.pincode}: {panel.avoid_couriers.map((a) => `${a.courier}${a.why === "doorstep" ? " (keeps refusing doorstep delivery)" : ""}`).join(", ")}.
            </Text>
          )}
          <Label size="small" htmlFor="ship-courier">Courier</Label>
          <Input id="ship-courier" maxLength={60} value={form.courier_name} placeholder="e.g. Delhivery" onChange={(e) => { setForm({ ...form, courier_name: e.target.value }); setConfirmed(false) }} />
          {avoided && (
            <label className="flex items-center gap-x-2 text-small">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              {avoided.courier} already has this parcel
            </label>
          )}
          <Label size="small" htmlFor="ship-awb">AWB (tracking number)</Label>
          <Input id="ship-awb" maxLength={40} value={form.awb} onChange={(e) => setForm({ ...form, awb: e.target.value })} />
          <Label size="small" htmlFor="ship-url">Tracking link (https)</Label>
          <Input id="ship-url" maxLength={500} type="url" value={form.tracking_url} placeholder="https://" onChange={(e) => setForm({ ...form, tracking_url: e.target.value })} />
          <Textarea placeholder="Note for the team (optional)" maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <Button
            size="small"
            className="self-start"
            isLoading={ship.isPending}
            disabled={!form.courier_name.trim() || !form.awb.trim() || !form.tracking_url.trim() || (!!avoided && !confirmed)}
            onClick={() => ship.mutate({ courier_name: form.courier_name.trim(), awb: form.awb.trim(), tracking_url: form.tracking_url.trim(), ...(form.note.trim() ? { note: form.note.trim() } : {}), ...(avoided && confirmed ? { ignore_courier_rule: true as const } : {}) }, done("Package marked shipped."))}
          >
            Mark shipped
          </Button>
        </div>
      )}

      {later.length > 0 && (
        <div className="flex flex-col gap-y-2">
          <Text size="small" weight="plus">Next step</Text>
          <div className="flex flex-wrap gap-2">
            {later.map((k) => (
              <Button key={k} size="small" variant={pending === k ? "primary" : "secondary"} onClick={() => setPending(k)}>{STEP_LABEL[k]}</Button>
            ))}
          </div>
          {pending && pending !== "picked_up" && (
            <div className="flex flex-col gap-y-2 rounded-md border p-3">
              {pending === "delivery_attempted" && (
                <>
                  <Label size="small" weight="plus">Why did the delivery fail?</Label>
                  <Select value={ndr} onValueChange={setNdr}>
                    <Select.Trigger><Select.Value /></Select.Trigger>
                    <Select.Content>
                      {NDR_REASONS.map(([v, l]) => <Select.Item key={v} value={v}>{l}</Select.Item>)}
                    </Select.Content>
                  </Select>
                </>
              )}
              <Textarea placeholder="Note for the team (optional)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2">
                <Button
                  size="small"
                  isLoading={step.isPending}
                  onClick={() => step.mutate({ step: pending, ...(pending === "delivery_attempted" ? { ndr_reason: ndr } : {}), ...(note.trim() ? { note: note.trim() } : {}) }, done(`${STEP_LABEL[pending]} recorded.`))}
                >
                  Record: {STEP_LABEL[pending]}
                </Button>
                <Button size="small" variant="secondary" onClick={() => setPending(null)}>Back</Button>
              </div>
            </div>
          )}
        </div>
      )}

      {!canShip && !later.length && !s && <Text size="small" className="text-ui-fg-subtle">Nothing to ship.</Text>}

      {panel.events.length > 0 && (
        <div className="flex flex-col gap-y-1 border-t pt-3">
          <Text size="small" weight="plus">Delivery events</Text>
          {panel.events.map((e) => (
            <Text key={e.id} size="small" className="text-ui-fg-subtle">
              {when(e.occurred_at)} · {e.event === "needs_attention" ? "Problem reported" : STATUS_LABEL[e.status_after] ?? e.status_after}
              {e.ndr_reason ? ` · ${NDR_REASONS.find(([v]) => v === e.ndr_reason)?.[1] ?? e.ndr_reason}` : ""}
              {e.note ? ` · ${e.note}` : ""} · {e.actor_type === "admin" ? "our team" : e.actor_type} ({e.raw_code})
            </Text>
          ))}
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.after" })

export default OrderShipping
