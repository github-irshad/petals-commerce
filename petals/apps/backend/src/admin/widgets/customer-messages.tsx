import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminCustomer, DetailWidgetProps } from "@medusajs/framework/types"
import { Container, Heading, StatusBadge, Table, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"

type Message = { id: string; template: string; channel: "whatsapp" | "sms" | null; fell_back: boolean; to_last4: string | null; status: "sending" | "sent" | "failed" | "skipped"; failure_code: string | null; sent_at: string | null; created_at: string }

const COLOR = { sent: "green", failed: "red", sending: "orange", skipped: "grey" } as const
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })

/** SMS and WhatsApp messages sent to this shopper (#92): no text, last 4 digits only. */
const CustomerMessages = ({ data }: DetailWidgetProps<AdminCustomer>) => {
  const q = useQuery({
    queryKey: ["sbm-customer-messages", data.id],
    queryFn: async () => {
      const res = await fetch(`/admin/v1/customers/${data.id}/messages?limit=20`, { credentials: "include" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(body?.message ?? "") || "Couldn't load messages.")
      return body as { messages: Message[]; count: number }
    },
  })
  return (
    <Container className="flex flex-col gap-y-2 p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Messages sent</Heading>
        <Text size="small" className="text-ui-fg-subtle">Order updates by WhatsApp and SMS. The text and full number aren&apos;t kept.</Text>
      </div>
      {q.isLoading ? (
        <Text size="small" className="px-6 pb-4 text-ui-fg-subtle">Loading…</Text>
      ) : q.isError ? (
        <Text size="small" className="px-6 pb-4 text-ui-fg-error">{(q.error as Error).message}</Text>
      ) : !q.data?.messages.length ? (
        <Text size="small" className="px-6 pb-4 text-ui-fg-subtle">No messages yet.</Text>
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>When</Table.HeaderCell>
              <Table.HeaderCell>Message</Table.HeaderCell>
              <Table.HeaderCell>Channel</Table.HeaderCell>
              <Table.HeaderCell>Status</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {q.data.messages.map((m) => (
              <Table.Row key={m.id}>
                <Table.Cell>{when(m.sent_at ?? m.created_at)}</Table.Cell>
                <Table.Cell>{m.template}</Table.Cell>
                <Table.Cell>
                  {m.channel === "whatsapp" ? "WhatsApp" : m.channel === "sms" ? "SMS" : "—"}
                  {m.fell_back ? " (fallback)" : ""}
                  {m.to_last4 ? ` · ••${m.to_last4}` : ""}
                </Table.Cell>
                <Table.Cell>
                  <StatusBadge color={COLOR[m.status]}>{m.status}</StatusBadge>
                  {m.failure_code ? <Text size="xsmall" className="text-ui-fg-subtle">{m.failure_code}</Text> : null}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "customer.details.after" })

export default CustomerMessages
