import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ArrowUturnLeft } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Table, Tabs, Text } from "@medusajs/ui"
import { useState } from "react"
import { Link } from "react-router-dom"
import { STATUS_LABEL, useParcelProblems } from "../../lib/shipping"
import { PAGE, REFUND_COLOR, REFUND_KIND, REFUND_LABEL, rupees, useCancellations, useRefunds } from "../../lib/order-care"

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

/** /app/package-care: cancel requests waiting for the team, package refunds (#44) and parcels the courier has a problem with (EC-309). Decide a request on its order page. */
const PackageCarePage = () => {
  const [tab, setTab] = useState<"requests" | "refunds" | "problems">("requests")
  const [refundStatus, setRefundStatus] = useState("failed")
  const [page, setPage] = useState(0)
  const requests = useCancellations(tab === "requests" ? "requested" : "all", page * PAGE)
  const refunds = useRefunds(refundStatus, page * PAGE)
  const problems = useParcelProblems(PAGE, tab === "problems" ? page * PAGE : 0)
  const q = tab === "requests" ? requests : tab === "problems" ? problems : refunds
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Cancellations, refunds and parcel problems</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Shoppers can only ask to cancel a packed package; approve on the order page if the courier hasn't picked it up. A refund is On the way until the payment provider has paid it, which can take days. Failed online refunds are retried every 15 minutes, up to 5 times, and money never moves twice; after that, try again from the order page or refund from the provider's dashboard.
        </Text>
      </div>
      <div className="flex flex-wrap gap-4 px-6 py-4">
        <Tabs value={tab} onValueChange={(v) => { setTab(v as typeof tab); setPage(0) }}>
          <Tabs.List>
            <Tabs.Trigger value="requests">Cancel requests</Tabs.Trigger>
            <Tabs.Trigger value="refunds">Refunds</Tabs.Trigger>
            <Tabs.Trigger value="problems">Parcel problems{problems.data?.count ? ` (${problems.data.count})` : ""}</Tabs.Trigger>
          </Tabs.List>
        </Tabs>
        {tab === "refunds" && (
          <Tabs value={refundStatus} onValueChange={(v) => { setRefundStatus(v); setPage(0) }}>
            <Tabs.List>
              {["failed", "pending_payout", "processing", "refunded", "all"].map((s) => (
                <Tabs.Trigger key={s} value={s}>{s === "all" ? "All" : REFUND_LABEL[s as keyof typeof REFUND_LABEL]}</Tabs.Trigger>
              ))}
            </Tabs.List>
          </Tabs>
        )}
      </div>
      {q.isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading…</Text>
      ) : q.isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(q.error as Error).message}</Text>
      ) : tab === "requests" ? (
        (requests.data?.cancellations ?? []).length === 0 ? (
          <Text className="px-6 py-8 text-ui-fg-subtle">No cancel requests waiting.</Text>
        ) : (
          <Table>
            <Table.Header><Table.Row><Table.HeaderCell>Asked</Table.HeaderCell><Table.HeaderCell>Package</Table.HeaderCell><Table.HeaderCell>Reason</Table.HeaderCell></Table.Row></Table.Header>
            <Table.Body>
              {requests.data!.cancellations.map((c) => (
                <Table.Row key={c.id}>
                  <Table.Cell>{when(c.created_at)}</Table.Cell>
                  <Table.Cell><Link to={`/orders/${c.order_id}`} className="text-ui-fg-interactive">{c.order_id}</Link></Table.Cell>
                  <Table.Cell className="max-w-[360px] whitespace-normal">{c.reason_label}{c.note ? ` · “${c.note}”` : ""}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )
      ) : tab === "problems" ? (
        (problems.data?.problems ?? []).length === 0 ? (
          <Text className="px-6 py-8 text-ui-fg-subtle">No parcel needs you.</Text>
        ) : (
          <Table>
            <Table.Header><Table.Row><Table.HeaderCell>Since</Table.HeaderCell><Table.HeaderCell>Package</Table.HeaderCell><Table.HeaderCell>Problem</Table.HeaderCell><Table.HeaderCell>Courier</Table.HeaderCell><Table.HeaderCell>Status</Table.HeaderCell></Table.Row></Table.Header>
            <Table.Body>
              {problems.data!.problems.map((x) => (
                <Table.Row key={x.order_id}>
                  <Table.Cell>{x.since ? when(x.since) : ""}</Table.Cell>
                  <Table.Cell><Link to={`/orders/${x.order_id}`} className="text-ui-fg-interactive">{x.order_id}</Link></Table.Cell>
                  <Table.Cell className="max-w-[320px] whitespace-normal">{x.attention_label}</Table.Cell>
                  <Table.Cell>{x.courier_name} · {x.awb}</Table.Cell>
                  <Table.Cell>{STATUS_LABEL[x.status]}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )
      ) : (refunds.data?.refunds ?? []).length === 0 ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">No refunds here.</Text>
      ) : (
        <Table>
          <Table.Header><Table.Row><Table.HeaderCell>Date</Table.HeaderCell><Table.HeaderCell>Package</Table.HeaderCell><Table.HeaderCell>For</Table.HeaderCell><Table.HeaderCell>Amount</Table.HeaderCell><Table.HeaderCell>Status</Table.HeaderCell></Table.Row></Table.Header>
          <Table.Body>
            {refunds.data!.refunds.map((r) => (
              <Table.Row key={r.id}>
                <Table.Cell>{when(r.created_at)}</Table.Cell>
                <Table.Cell><Link to={`/orders/${r.order_id}`} className="text-ui-fg-interactive">{r.order_id}</Link></Table.Cell>
                <Table.Cell>{REFUND_KIND[r.kind]}{r.method === "upi" && r.upi_last4 ? ` · UPI ••••${r.upi_last4}` : ""}</Table.Cell>
                <Table.Cell>{rupees(r.amount)}</Table.Cell>
                <Table.Cell>
                  <StatusBadge color={REFUND_COLOR[r.status]}>{REFUND_LABEL[r.status]}</StatusBadge>
                  {r.error ? <span className="block max-w-[280px] whitespace-normal text-ui-fg-error">{r.error}</span> : null}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}
      {(() => {
        const count = q.data?.count ?? 0
        return count > PAGE ? (
          <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.ceil(count / PAGE)} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />
        ) : null
      })()}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Cancellations and refunds", icon: ArrowUturnLeft })

export default PackageCarePage
