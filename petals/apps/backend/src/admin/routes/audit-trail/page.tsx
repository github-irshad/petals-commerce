import { defineRouteConfig } from "@medusajs/admin-sdk"
import { DocumentText } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Input, Label, Table, Tabs, Text } from "@medusajs/ui"
import { useState } from "react"
import { PAGE, useAuditEvents, type AuditEvent, type AuditFilters } from "../../lib/audit"

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
const KINDS: [AuditFilters["kind"], string][] = [["all", "Everything"], ["admin_action", "Admin actions"], ["price", "Price changes"], ["refund", "Refunds"]]
const WHO = { admin: "Team", seller: "Seller", customer: "Shopper", system: "Automatic" }
const PRICE: Record<string, string> = { "price.changed": "Price changed", "price.added": "Price added", "price.removed": "Price removed" }

const words = (s: string) => s.replace(/[._-]+/g, " ").trim()
const money = (v: Record<string, unknown> | null) => {
  if (!v || typeof v.amount !== "number") return "–"
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: String(v.currency_code ?? "inr") }).format(v.amount)
  } catch {
    return String(v.amount)
  }
}
const what = (e: AuditEvent) => {
  if (e.kind === "price") return `${PRICE[e.action] ?? words(e.action)}: ${money(e.before)} → ${money(e.after)}`
  if (e.kind === "refund") return `Refund of ${money(e.after)}`
  const changed = changes(e)
  if (changed.length) return `${changed.slice(0, 2).join("; ")}${changed.length > 2 ? `; and ${changed.length - 2} more` : ""}`
  const values = Object.values((e.after?.values as Record<string, unknown>) ?? {}).join(", ")
  const text = words(e.action.replace(/^admin\./, ""))
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${values ? `: ${values}` : ""}`
}
/** The settings that changed, old and new, in the words of the admin screens. */
const SETTINGS: Record<string, { label: string; on?: string; off?: string }> = {
  shown: { label: "Shop menu", on: "Shown", off: "Hidden" },
  shown_women: { label: "Shop menu, under Women", on: "Shown", off: "Hidden" },
  shown_men: { label: "Shop menu, under Men", on: "Shown", off: "Hidden" },
  cod_allowed: { label: "Cash on delivery" },
  cod_enabled: { label: "Cash on delivery" },
  is_mikes_pick: { label: "Mike's pick", on: "Yes", off: "No" },
  returnable: { label: "Can be returned", on: "Yes", off: "No" },
}
const changes = (e: AuditEvent) => {
  const old = (e.before?.changed ?? {}) as Record<string, unknown>
  const now = (e.after?.changed ?? {}) as Record<string, unknown>
  return Object.keys(now).map((k) => {
    const s = SETTINGS[k]
    const say = (v: unknown) => (v === true ? (s?.on ?? "On") : v === false ? (s?.off ?? "Off") : v == null ? "not set" : String(v))
    const label = s?.label ?? words(k)
    return `${label.charAt(0).toUpperCase()}${label.slice(1)}: ${say(old[k])} → ${say(now[k])}`
  })
}
const who = (e: AuditEvent) => (e.actor_name ? `${e.actor_name}` : e.actor_id?.startsWith("apk_") ? "API key" : WHO[e.actor_type])

const Line = ({ label, value }: { label: string; value: string | null | undefined }) =>
  value ? (
    <div className="flex flex-col">
      <Text size="small" className="text-ui-fg-subtle">{label}</Text>
      <Text size="small" className="break-words">{value}</Text>
    </div>
  ) : null

const EventDrawer = ({ event, onClose }: { event: AuditEvent | null; onClose: () => void }) => (
  <Drawer open={!!event} onOpenChange={(o) => !o && onClose()}>
    <Drawer.Content>
      <Drawer.Header><Drawer.Title>{event ? what(event) : ""}</Drawer.Title></Drawer.Header>
      <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
        {event && (
          <>
            <Line label="When" value={when(event.occurred_at)} />
            <Line label="Who" value={`${who(event)} (${WHO[event.actor_type]}${event.actor_id ? `, ${event.actor_id}` : ""})`} />
            <Line label="Changed item" value={event.entity_id ? `${event.entity_name ? `${event.entity_name} · ` : ""}${words(event.entity_type ?? "")} ${event.entity_id}` : null} />
            {changes(event).length > 0 && (
              <div className="flex flex-col">
                <Text size="small" className="text-ui-fg-subtle">Before → after</Text>
                {changes(event).map((c) => <Text key={c} size="small" className="break-words">{c}</Text>)}
              </div>
            )}
            <Line label="Request" value={event.after?.request as string} />
            <Line label="Fields sent" value={(event.after?.fields as string[] | undefined)?.join(", ")} />
            <Line label="For" value={event.after?.for as string} />
            <Line label="Paid back through" value={event.after?.provider as string} />
            <Line label="Price list" value={((event.after ?? event.before)?.price_list_id as string) ?? null} />
            <Line label="Only when" value={((event.after ?? event.before)?.rules as string[] | undefined)?.join(", ")} />
            <Line label="IP address" value={event.ip} />
            <Line label="Device" value={event.user_agent} />
          </>
        )}
      </Drawer.Body>
    </Drawer.Content>
  </Drawer>
)

/** /app/audit-trail: who did what (#49). Nothing here can be changed or deleted. */
const AuditTrailPage = () => {
  const [filters, setFilters] = useState<AuditFilters>({ kind: "all", id: "", from: "", to: "" })
  const [id, setId] = useState("")
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<AuditEvent | null>(null)
  const { data, isLoading, isError, error } = useAuditEvents(filters, page * PAGE)
  const rows = data?.events ?? []
  const count = data?.count ?? 0
  const set = (f: Partial<AuditFilters>) => {
    setFilters({ ...filters, ...f })
    setPage(0)
  }
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Audit trail</Heading>
        <Text size="small" className="text-ui-fg-subtle">Changes made in admin, price changes and refunds, newest first. Entries can't be changed or deleted.</Text>
      </div>
      <div className="flex flex-col gap-y-4 px-6 py-4">
        <Tabs value={filters.kind} onValueChange={(v) => set({ kind: v as AuditFilters["kind"] })}>
          <Tabs.List>{KINDS.map(([v, label]) => <Tabs.Trigger key={v} value={v}>{label}</Tabs.Trigger>)}</Tabs.List>
        </Tabs>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); set({ id: id.trim() }) }}>
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="audit-id" size="small">ID of the item or person</Label>
            <Input id="audit-id" size="small" className="w-72" value={id} maxLength={100} placeholder="variant_… or user_…" onChange={(e) => setId(e.target.value)} />
          </div>
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="audit-from" size="small">From</Label>
            <Input id="audit-from" size="small" type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} />
          </div>
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="audit-to" size="small">To</Label>
            <Input id="audit-to" size="small" type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} />
          </div>
          <Button size="small" variant="secondary" type="submit">Search</Button>
        </form>
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Loading…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">Nothing found.</Text> : (
        <>
          <Table>
            <Table.Header><Table.Row><Table.HeaderCell>When</Table.HeaderCell><Table.HeaderCell>Who</Table.HeaderCell><Table.HeaderCell>What</Table.HeaderCell><Table.HeaderCell>Changed item</Table.HeaderCell></Table.Row></Table.Header>
            <Table.Body>
              {rows.map((e) => (
                <Table.Row key={e.id} className="cursor-pointer" onClick={() => setOpen(e)}>
                  <Table.Cell className="whitespace-nowrap">{when(e.occurred_at)}</Table.Cell>
                  <Table.Cell>{who(e)}</Table.Cell>
                  <Table.Cell className="whitespace-normal">{what(e)}</Table.Cell>
                  <Table.Cell className="max-w-56 truncate">{e.entity_name ?? e.entity_id ?? "–"}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.max(1, Math.ceil(count / PAGE))} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />
        </>
      )}
      <EventDrawer event={open} onClose={() => setOpen(null)} />
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Audit trail", icon: DocumentText })

export default AuditTrailPage
