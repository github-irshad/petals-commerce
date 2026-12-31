import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ReceiptPercent } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Table, Tabs, Text } from "@medusajs/ui"
import { useState } from "react"
import { REFUND_PAGE_SIZE, REFUND_STATUS, useOrphanRefunds, type RefundStatus } from "../../lib/payment-checks"

const COLOR: Record<RefundStatus, "orange" | "green" | "red"> = { pending: "orange", refunded: "green", failed: "red" }
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** /app/payment-refunds: money taken with no order, given back by the payment check (board #208). */
const PaymentRefundsPage = () => {
  const [status, setStatus] = useState<RefundStatus | "all">("all")
  const [page, setPage] = useState(0)
  const { data, isLoading, isError, error } = useOrphanRefunds(status, page * REFUND_PAGE_SIZE)
  const rows = data?.refunds ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Payment refunds</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Payments the shopper made that ended up with no order (for example, the bag changed after paying). The payment check refunds each one in full, once. A refund is On the way until the provider has paid it. A failed refund is tried again up to 5 times; after that, refund it from the payment provider's dashboard.
        </Text>
      </div>
      <div className="px-6 py-4">
        <Tabs
          value={status}
          onValueChange={(v) => {
            setStatus(v as RefundStatus | "all")
            setPage(0)
          }}
        >
          <Tabs.List>
            {(["all", "failed", "pending", "refunded"] as const).map((s) => (
              <Tabs.Trigger key={s} value={s}>
                {s === "all" ? "All" : REFUND_STATUS[s]}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs>
      </div>
      {isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading refunds…</Text>
      ) : isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text>
      ) : rows.length === 0 ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">No refunds here.</Text>
      ) : (
        <>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Date</Table.HeaderCell>
                <Table.HeaderCell>Payment</Table.HeaderCell>
                <Table.HeaderCell>Amount</Table.HeaderCell>
                <Table.HeaderCell>Why</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.id}>
                  <Table.Cell>{new Date(r.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Table.Cell>
                  <Table.Cell className="font-mono text-xs">
                    {r.provider} {r.provider_payment_id}
                  </Table.Cell>
                  <Table.Cell>{rupees(r.amount)}</Table.Cell>
                  <Table.Cell className="max-w-[360px] whitespace-normal text-ui-fg-subtle">
                    {r.reason}
                    {r.error ? <span className="block text-ui-fg-error">{r.error}</span> : null}
                  </Table.Cell>
                  <Table.Cell>
                    <StatusBadge color={COLOR[r.status]}>{REFUND_STATUS[r.status]}</StatusBadge>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination
            count={count}
            pageSize={REFUND_PAGE_SIZE}
            pageIndex={page}
            pageCount={Math.max(1, Math.ceil(count / REFUND_PAGE_SIZE))}
            canPreviousPage={page > 0}
            canNextPage={(page + 1) * REFUND_PAGE_SIZE < count}
            previousPage={() => setPage(page - 1)}
            nextPage={() => setPage(page + 1)}
          />
        </>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Payment refunds", icon: ReceiptPercent })

export default PaymentRefundsPage
