import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminCustomer, DetailWidgetProps } from "@medusajs/framework/types"
import { Container, Heading, StatusBadge, Text } from "@medusajs/ui"
import { RISK_COLOR, RISK_LABEL, useReturnRisk } from "../lib/order-care"

/** Return-abuse risk on the customer page (#45): level, why, and what it changes. */
const CustomerReturnRisk = ({ data }: DetailWidgetProps<AdminCustomer>) => {
  const { data: risk, isLoading, isError, error } = useReturnRisk(data.id)
  return (
    <Container className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Return risk</Heading>
        {risk && <StatusBadge color={RISK_COLOR[risk.level]}>{RISK_LABEL[risk.level]}</StatusBadge>}
      </div>
      {isLoading ? (
        <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
      ) : isError ? (
        <Text size="small" className="text-ui-fg-error">{(error as Error).message}</Text>
      ) : risk ? (
        <>
          {risk.reasons.length ? (
            <ul className="m-0 list-disc pl-5">
              {risk.reasons.map((r) => <li key={r}><Text size="small">{r}</Text></li>)}
            </ul>
          ) : (
            <Text size="small" className="text-ui-fg-subtle">Nothing unusual in their order history.</Text>
          )}
          <Text size="small" className="text-ui-fg-subtle">
            {risk.level === "high" ? "Returns need photos and team review, and cash on delivery is off." : risk.level === "medium" ? "Returns need photos and team review." : "Eligible returns are approved at once."} From order history only.
          </Text>
        </>
      ) : null}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "customer.details.after" })

export default CustomerReturnRisk
