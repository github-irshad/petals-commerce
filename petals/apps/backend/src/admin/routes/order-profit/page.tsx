import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ChartBar } from "@medusajs/icons"
import { Button, Container, Drawer, Heading, Input, Label, Select, StatusBadge, Switch, Table, Text } from "@medusajs/ui"
import { useState } from "react"
import { SellerSelect } from "../../components/seller-select"
import { useCategoryPaths } from "../../lib/fees"
import { inr } from "../../lib/money-rules"
import { LINE_LABEL, useOrderProfit, type Profit, type ProfitFilters, type ProfitLine, type ProfitRow } from "../../lib/order-profit"
import { PAGE } from "../../lib/payouts"

const money = (n: number) => (n < 0 ? `−${inr(-n)}` : inr(n))
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
const names = (r: ProfitRow) => r.sellers.map((s) => s.name ?? s.id).join(", ")
const ALL = "all"

/** Every line with an amount, then the profit before and after running costs. */
const Breakdown = ({ of: p }: { of: Profit }) => (
  <Table>
    <Table.Body>
      {(Object.keys(LINE_LABEL) as ProfitLine[]).filter((k) => p.lines[k] !== 0).map((k) => (
        <Table.Row key={k}><Table.Cell>{LINE_LABEL[k]}</Table.Cell><Table.Cell className="text-right">{money(p.lines[k])}</Table.Cell></Table.Row>
      ))}
      <Table.Row><Table.Cell className="font-medium">Before running costs</Table.Cell><Table.Cell className="text-right font-medium">{money(p.profit)}</Table.Cell></Table.Row>
      <Table.Row><Table.Cell>Running costs (flat estimate)</Table.Cell><Table.Cell className="text-right">{money(-p.running)}</Table.Cell></Table.Row>
      <Table.Row><Table.Cell className="font-medium">{p.net < 0 ? "Loss" : "Profit"}</Table.Cell><Table.Cell className={`text-right font-medium ${p.net < 0 ? "text-ui-fg-error" : ""}`}>{money(p.net)}</Table.Cell></Table.Row>
    </Table.Body>
  </Table>
)

/** /app/order-profit: whether each order made money, and how much (#203). */
const OrderProfitPage = () => {
  const [filters, setFilters] = useState<ProfitFilters>({ from: "", to: "", seller_id: "", category_id: "", loss: false, by: "package" })
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<ProfitRow | null>(null)
  const { data, isLoading, isError, error } = useOrderProfit(filters, page * PAGE)
  const categories = useCategoryPaths()
  const set = (f: Partial<ProfitFilters>) => { setFilters({ ...filters, ...f }); setPage(0) }
  const rows = data?.orders ?? []
  const count = data?.count ?? 0
  const t = data?.totals
  return (
    <Container className="divide-y p-0">
      <div className="flex max-w-2xl flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Order profit</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          What we earn on each order less what it costs us. Our fees and coupons are the order&apos;s own; courier, payment and packaging costs are the estimates in Money rules at the time of the order. An order still on its way counts as delivered and kept, and is final once its seller is due to be paid.
        </Text>
      </div>
      <div className="flex flex-wrap items-end gap-4 px-6 py-4">
        <div className="flex flex-col gap-y-1"><Label size="small" htmlFor="profit-from">From</Label><Input id="profit-from" type="date" value={filters.from || data?.from || ""} onChange={(e) => set({ from: e.target.value })} /></div>
        <div className="flex flex-col gap-y-1"><Label size="small" htmlFor="profit-to">To</Label><Input id="profit-to" type="date" value={filters.to || data?.to || ""} onChange={(e) => set({ to: e.target.value })} /></div>
        <div className="flex w-56 flex-col gap-y-1">
          <Label size="small" htmlFor="profit-category">Category</Label>
          <Select value={filters.category_id || ALL} onValueChange={(v) => set({ category_id: v === ALL ? "" : v })}>
            <Select.Trigger id="profit-category"><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value={ALL}>All categories</Select.Item>
              {(categories.data ?? []).map((c) => <Select.Item key={c.id} value={c.id}>{c.path}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="flex w-44 flex-col gap-y-1">
          <Label size="small" htmlFor="profit-by">One row per</Label>
          <Select value={filters.by} onValueChange={(v) => set({ by: v as ProfitFilters["by"] })}>
            <Select.Trigger id="profit-by"><Select.Value /></Select.Trigger>
            <Select.Content><Select.Item value="package">Seller order</Select.Item><Select.Item value="checkout">Checkout</Select.Item></Select.Content>
          </Select>
        </div>
        <SellerSelect id="profit-seller" value={filters.seller_id} onChange={(seller_id) => set({ seller_id })} />
        <div className="flex h-8 items-center gap-2"><Switch id="profit-loss" checked={filters.loss} onCheckedChange={(loss) => set({ loss })} /><Label size="small" htmlFor="profit-loss">Only losses</Label></div>
        {filters.seller_id && <Button size="small" variant="secondary" onClick={() => set({ seller_id: "" })}>All sellers</Button>}
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Working out the profit…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : !t || rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">{filters.loss ? "No order lost money in this period." : "No orders in this period."}</Text> : (
        <>
          <div className="flex flex-wrap gap-6 px-6 py-4">
            <div className="flex min-w-56 flex-col gap-y-1">
              <Text size="small" className="text-ui-fg-subtle">{t.net < 0 ? "Loss" : "Profit"} on {t.orders} {filters.by === "checkout" ? "checkout(s)" : "order(s)"}</Text>
              <Heading level="h2" className={t.net < 0 ? "text-ui-fg-error" : ""}>{money(t.net)}</Heading>
              <Text size="small" className="text-ui-fg-subtle">{t.losses} lost money. {t.not_final} can still change.</Text>
            </div>
            <details className="min-w-72 flex-1"><summary className="txt-small cursor-pointer">Where it comes from</summary><Breakdown of={t} /></details>
          </div>
          <Table>
            <Table.Header><Table.Row>{["Order", "Placed", "Seller", "Before running costs", "After running costs", "Status", ""].map((h) => <Table.HeaderCell key={h}>{h}</Table.HeaderCell>)}</Table.Row></Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.id}>
                  <Table.Cell>{r.number}{r.packages > 1 ? ` (${r.packages} packages)` : ""}</Table.Cell>
                  <Table.Cell>{day(r.placed_at)}</Table.Cell>
                  <Table.Cell className="max-w-[220px] truncate">{names(r)}</Table.Cell>
                  <Table.Cell>{money(r.profit)}</Table.Cell>
                  <Table.Cell className={`font-medium ${r.net < 0 ? "text-ui-fg-error" : ""}`}>{money(r.net)}</Table.Cell>
                  <Table.Cell><StatusBadge color={r.final ? "green" : "orange"}>{r.final ? "Final" : "Can change"}</StatusBadge></Table.Cell>
                  <Table.Cell><Button size="small" variant="transparent" aria-label={`Open ${r.number}, ${names(r)}`} onClick={() => setOpen(r)}>Open</Button></Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.max(1, Math.ceil(count / PAGE))} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />
        </>
      )}
      {open && (
        <Drawer open onOpenChange={(o) => !o && setOpen(null)}>
          <Drawer.Content>
            <Drawer.Header><Drawer.Title>{open.number} · {names(open)}</Drawer.Title></Drawer.Header>
            <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
              <Text size="small" className="text-ui-fg-subtle">{open.final ? "Final." : "Can still change: it counts as delivered and kept until we know otherwise."}</Text>
              <Breakdown of={open} />
            </Drawer.Body>
          </Drawer.Content>
        </Drawer>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Order profit", icon: ChartBar })

export default OrderProfitPage
