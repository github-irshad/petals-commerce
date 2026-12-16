import { defineRouteConfig } from "@medusajs/admin-sdk"
import { MagnifyingGlass } from "@medusajs/icons"
import { Button, Container, Heading, Select, StatusBadge, Table, Tabs, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { REQUEST_PAGE_SIZE, REQUEST_STATUS, useProductRequests, useUpdateProductRequest, type ProductRequest, type RequestStatus } from "../../lib/product-requests"

const COLOR: Record<RequestStatus, "blue" | "grey" | "green" | "red"> = { new: "blue", reviewed: "grey", added: "green", declined: "red" }

function Row({ r }: { r: ProductRequest }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState(r.admin_note ?? "")
  const update = useUpdateProductRequest()
  const save = (body: { status?: RequestStatus; admin_note?: string | null }) =>
    update.mutate({ id: r.id, ...body }, { onSuccess: () => toast.success("Saved."), onError: (e) => toast.error((e as Error).message) })
  return (
    <>
      <Table.Row className="cursor-pointer" onClick={() => setOpen(!open)}>
        <Table.Cell className="max-w-[360px] truncate">{r.query}</Table.Cell>
        <Table.Cell className="max-w-[280px] truncate text-ui-fg-subtle">{r.details ?? "—"}</Table.Cell>
        <Table.Cell>{r.email ?? "—"}</Table.Cell>
        <Table.Cell>{new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</Table.Cell>
        <Table.Cell>
          <StatusBadge color={COLOR[r.status]}>{REQUEST_STATUS[r.status]}</StatusBadge>
        </Table.Cell>
      </Table.Row>
      {open && (
        <Table.Row>
          <td colSpan={5} className="bg-ui-bg-subtle px-6">
            <div className="flex flex-col gap-3 py-3">
              <Text size="small" className="whitespace-pre-line">
                <strong>{r.query}</strong>
                {r.details ? `\n${r.details}` : ""}
              </Text>
              <div className="flex flex-wrap items-center gap-3">
                <Text size="small" weight="plus">Status</Text>
                <Select value={r.status} onValueChange={(v) => save({ status: v as RequestStatus })}>
                  <Select.Trigger className="w-[200px]">
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    {(Object.keys(REQUEST_STATUS) as RequestStatus[]).map((s) => (
                      <Select.Item key={s} value={s}>
                        {REQUEST_STATUS[s]}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </div>
              <Textarea placeholder="Note for the team (not shown to the shopper)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              <Button size="small" variant="secondary" className="self-start" isLoading={update.isPending} onClick={() => save({ admin_note: note.trim() || null })}>
                Save note
              </Button>
            </div>
          </td>
        </Table.Row>
      )}
    </>
  )
}

/** /app/product-requests: what shoppers asked for when search found nothing (board #95). */
const ProductRequestsPage = () => {
  const [status, setStatus] = useState<RequestStatus | "all">("new")
  const [page, setPage] = useState(0)
  const { data, isLoading, isError, error } = useProductRequests(status, page * REQUEST_PAGE_SIZE)
  const rows = data?.product_requests ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Product requests</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          What shoppers asked for when search found nothing. Use them to look for new brands and products.
        </Text>
      </div>
      <div className="px-6 py-4">
        <Tabs
          value={status}
          onValueChange={(v) => {
            setStatus(v as RequestStatus | "all")
            setPage(0)
          }}
        >
          <Tabs.List>
            {(["new", "reviewed", "added", "declined", "all"] as const).map((s) => (
              <Tabs.Trigger key={s} value={s}>
                {s === "all" ? "All" : REQUEST_STATUS[s]}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs>
      </div>
      {isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading requests…</Text>
      ) : isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text>
      ) : rows.length === 0 ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">No requests here.</Text>
      ) : (
        <>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Looking for</Table.HeaderCell>
                <Table.HeaderCell>Details</Table.HeaderCell>
                <Table.HeaderCell>Email</Table.HeaderCell>
                <Table.HeaderCell>Date</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Row key={r.id} r={r} />
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination
            count={count}
            pageSize={REQUEST_PAGE_SIZE}
            pageIndex={page}
            pageCount={Math.max(1, Math.ceil(count / REQUEST_PAGE_SIZE))}
            canPreviousPage={page > 0}
            canNextPage={(page + 1) * REQUEST_PAGE_SIZE < count}
            previousPage={() => setPage(page - 1)}
            nextPage={() => setPage(page + 1)}
          />
        </>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Product requests", icon: MagnifyingGlass })

export default ProductRequestsPage
