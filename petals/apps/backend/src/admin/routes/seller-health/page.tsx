import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ChartBar } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Input, Label, Select, StatusBadge, Table, Tabs, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { LEVEL_LABEL, PAGE, useDecideAppeal, useSaveStandards, useSellerHealth, useSellerHealthList, useSellerStandards, useSetLevel, type Level, type Rules, type Step, type View } from "../../lib/seller-health"

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
const COLOR: Record<Level, "orange" | "red"> = { warning: "orange", restricted: "orange", paused: "red", suspended: "red" }
const VIEWS: [View, string][] = [["attention", "Needs attention"], ["appeals", "Appeals to answer"], ["all", "All sellers"]]
const TARGETS: [string, string][] = [
  ["order_defect_rate", "Order defect rate, at most %"],
  ["replies_in_time", "Replied within 24 hours, at least %"],
  ["late_dispatch", "Late dispatch, at most %"],
  ["seller_cancellations", "Cancelled by seller, at most %"],
  ["valid_tracking", "Valid tracking, at least %"],
]

const StepText = ({ s }: { s: Step }) => (
  <div className="flex flex-col gap-y-1">
    <Text size="small" weight="plus">{LEVEL_LABEL[s.level]} · {day(s.starts_at)}{s.ended_at ? ` to ${day(s.ended_at)}` : ""}</Text>
    <Text size="small">{s.reason}</Text>
    {s.appeal && <Text size="small" className="whitespace-pre-wrap text-ui-fg-subtle">Appeal ({s.appeal.status}, {day(s.appeal.sent_at)}): “{s.appeal.text}”{s.appeal.note ? ` Our answer: ${s.appeal.note}` : ""}</Text>}
    {s.ended_reason && <Text size="small" className="text-ui-fg-subtle">Ended: {s.ended_reason}</Text>}
  </div>
)

/** One seller: numbers, the step in force, their appeal, and acting by hand. */
const HealthDrawer = ({ id, onClose }: { id: string | null; onClose: () => void }) => {
  const { data, isLoading, isError, error } = useSellerHealth(id)
  const setLevel = useSetLevel()
  const decide = useDecideAppeal()
  const [level, setPicked] = useState<Level | "lifted" | "">("")
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const close = () => {
    setPicked("")
    setReason("")
    setNote("")
    onClose()
  }
  const done = (text: string) => ({ onSuccess: () => { toast.success(text); close() }, onError: (e: Error) => { toast.error(e.message) } })
  const p = data?.performance
  const active = p?.active ?? null
  const choices = [...(Object.keys(LEVEL_LABEL) as Level[]).filter((l) => l !== active?.level), ...(active ? (["lifted"] as const) : [])]
  return (
    <Drawer open={!!id} onOpenChange={(o) => !o && close()}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>{data?.seller.display_name ?? "Seller"}</Drawer.Title></Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-5 overflow-y-auto">
          {isLoading ? <Text size="small">Loading…</Text> : isError ? <Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text> : data && p ? (
            <>
              <Table>
                <Table.Header><Table.Row><Table.HeaderCell>Number</Table.HeaderCell><Table.HeaderCell>Now</Table.HeaderCell><Table.HeaderCell>Target</Table.HeaderCell></Table.Row></Table.Header>
                <Table.Body>
                  {p.metrics.map((m) => (
                    <Table.Row key={m.key}>
                      <Table.Cell className="whitespace-normal">{m.label} ({m.days} days)</Table.Cell>
                      <Table.Cell className={m.state === "slipped" ? "font-medium text-ui-fg-error" : ""}>{m.rate === null ? "–" : `${m.rate}% (${m.count} of ${m.total})`}{m.state === "too_few" ? " · too few to judge" : ""}</Table.Cell>
                      <Table.Cell>{m.kind === "max" ? "≤" : "≥"} {m.target}%</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
              {active ? <StepText s={active} /> : <Text size="small">No step in force.</Text>}
              {active?.appeal?.status === "open" && (
                <div className="flex flex-col gap-y-2 border-t pt-3">
                  <Label htmlFor="appeal-note">Your answer (the seller sees it)</Label>
                  <Textarea id="appeal-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
                  <Text size="small" className="text-ui-fg-subtle">Accepting ends the step now. The daily check then starts nothing new for 30 days.</Text>
                  <div className="flex gap-2">
                    <Button size="small" isLoading={decide.isPending} disabled={note.trim().length < 5} onClick={() => decide.mutate({ id: active.id, decision: "accept", note: note.trim() }, done("Appeal accepted. The step has ended."))}>Accept</Button>
                    <Button size="small" variant="danger" isLoading={decide.isPending} disabled={note.trim().length < 5} onClick={() => decide.mutate({ id: active.id, decision: "reject", note: note.trim() }, done("Appeal refused. The step stays."))}>Refuse</Button>
                  </div>
                </div>
              )}
              <div className="flex flex-col gap-y-2 border-t pt-3">
                <Label>Act by hand</Label>
                <Select value={level} onValueChange={(v) => setPicked(v as Level | "lifted")}>
                  <Select.Trigger><Select.Value placeholder="Choose a step" /></Select.Trigger>
                  <Select.Content>{choices.map((l) => <Select.Item key={l} value={l}>{l === "lifted" ? "Lift the step" : LEVEL_LABEL[l]}</Select.Item>)}</Select.Content>
                </Select>
                <Textarea aria-label="Reason" placeholder="Reason (the seller sees it)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
                <Text size="small" className="text-ui-fg-subtle">Restricted: no new products. Paused: no new orders either, but orders already placed must still ship. Suspended: Seller Centre is closed too, so our team handles open orders. A step set by hand stays until you lift it.</Text>
                <Button size="small" variant="secondary" className="self-start" isLoading={setLevel.isPending} disabled={!level || reason.trim().length < 5} onClick={() => level && setLevel.mutate({ id: data.seller.id, level, reason: reason.trim() }, done("Saved. The seller has been told."))}>Save</Button>
              </div>
              {p.history.length > 0 && <div className="flex flex-col gap-y-3 border-t pt-3"><Label>Earlier steps</Label>{p.history.map((h) => <StepText key={h.id} s={h} />)}</div>}
            </>
          ) : null}
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

const StandardsForm = ({ rules, onClose }: { rules: Rules; onClose: () => void }) => {
  const save = useSaveStandards()
  const [t, setT] = useState<Record<string, string>>(Object.fromEntries(Object.entries(rules.targets).map(([k, v]) => [k, String(v)])))
  const [n, setN] = useState({ min_orders: String(rules.min_orders), restrict_after_days: String(rules.restrict_after_days), pause_after_days: String(rules.pause_after_days) })
  const blank = [...Object.values(t), ...Object.values(n)].some((v) => !v.trim())
  const submit = () =>
    save.mutate(
      { targets: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Number(v)])), min_orders: Number(n.min_orders), restrict_after_days: Number(n.restrict_after_days), pause_after_days: Number(n.pause_after_days) },
      { onSuccess: () => { toast.success("Targets saved."); onClose() }, onError: (e) => { toast.error((e as Error).message) } }
    )
  const field = (id: string, label: string, value: string, set: (v: string) => void, step: string) => (
    <div key={id} className="flex flex-col gap-y-1">
      <Label htmlFor={id} size="small">{label}</Label>
      <Input id={id} type="number" min={0} step={step} value={value} onChange={(e) => set(e.target.value)} />
    </div>
  )
  return (
    <>
      <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
        {TARGETS.map(([k, label]) => field(k, label, t[k] ?? "", (v) => setT({ ...t, [k]: v }), "0.1"))}
        {field("min_orders", "Orders needed before a number counts", n.min_orders, (v) => setN({ ...n, min_orders: v }), "1")}
        {field("restrict_after_days", "Days from warning to restricted", n.restrict_after_days, (v) => setN({ ...n, restrict_after_days: v }), "1")}
        {field("pause_after_days", "Days from restricted to paused", n.pause_after_days, (v) => setN({ ...n, pause_after_days: v }), "1")}
        <Text size="small" className="text-ui-fg-subtle">Used from the next daily check (5:30 am). Sellers see the new targets straight away.</Text>
      </Drawer.Body>
      <Drawer.Footer><Button isLoading={save.isPending} disabled={blank} onClick={submit}>Save targets</Button></Drawer.Footer>
    </>
  )
}

const StandardsDrawer = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { data, isError, error } = useSellerStandards()
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>Seller targets</Drawer.Title></Drawer.Header>
        {data ? <StandardsForm rules={data} onClose={onClose} /> : <Drawer.Body><Text size="small" className={isError ? "text-ui-fg-error" : ""}>{isError ? (error as Error).message : "Loading…"}</Text></Drawer.Body>}
      </Drawer.Content>
    </Drawer>
  )
}

/** /app/seller-health: sellers whose numbers slipped, their appeals, and the targets (#129). */
const SellerHealthPage = () => {
  const [view, setView] = useState<View>("attention")
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [targets, setTargets] = useState(false)
  const { data, isLoading, isError, error } = useSellerHealthList(view, page * PAGE)
  const rows = data?.sellers ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex items-start justify-between gap-4 px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <Heading level="h1">Seller health</Heading>
          <Text size="small" className="text-ui-fg-subtle">Checked every morning. A seller whose number slips is warned, then can't add products, then is paused. A warning or restriction ends by itself when the numbers recover; a pause ends only when you lift it.</Text>
        </div>
        <Button size="small" variant="secondary" onClick={() => setTargets(true)}>Targets</Button>
      </div>
      <div className="px-6 py-4">
        <Tabs value={view} onValueChange={(v) => { setView(v as View); setPage(0) }}>
          <Tabs.List>{VIEWS.map(([v, label]) => <Tabs.Trigger key={v} value={v}>{label}</Tabs.Trigger>)}</Tabs.List>
        </Tabs>
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Loading sellers…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">Nothing here.</Text> : (
        <>
          <Table>
            <Table.Header><Table.Row><Table.HeaderCell>Seller</Table.HeaderCell><Table.HeaderCell>Step</Table.HeaderCell><Table.HeaderCell>Since</Table.HeaderCell><Table.HeaderCell>Outside target</Table.HeaderCell></Table.Row></Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.id} className="cursor-pointer" onClick={() => setOpen(r.id)}>
                  <Table.Cell>{r.display_name}</Table.Cell>
                  <Table.Cell>{r.active ? <StatusBadge color={COLOR[r.active.level]}>{LEVEL_LABEL[r.active.level]}{r.active.appeal_status === "open" ? " · appeal" : ""}</StatusBadge> : r.status === "approved" ? "–" : r.status}</Table.Cell>
                  <Table.Cell>{r.active ? day(r.active.starts_at) : "–"}</Table.Cell>
                  <Table.Cell className="whitespace-normal">{r.slipped.map((m) => `${m.label} ${m.rate}%`).join(", ") || "–"}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          {count > PAGE && <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.ceil(count / PAGE)} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />}
        </>
      )}
      <HealthDrawer id={open} onClose={() => setOpen(null)} />
      <StandardsDrawer open={targets} onClose={() => setTargets(false)} />
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Seller health", icon: ChartBar })

export default SellerHealthPage
