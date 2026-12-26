import { defineRouteConfig } from "@medusajs/admin-sdk"
import { BuildingStorefront } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Table, Tabs, Text } from "@medusajs/ui"
import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { PAGE, STATUS, useApplications, when } from "../../lib/seller-applications"

const TABS = ["submitted", "in_review", "needs_changes"]

/** /app/seller-applications: people who applied to sell, oldest first (#102, EC-260). */
const SellerApplicationsPage = () => {
  const [status, setStatus] = useState("submitted")
  const [page, setPage] = useState(0)
  const navigate = useNavigate()
  const { data, isLoading, isError, error } = useApplications(status, page * PAGE)
  const rows = data?.sellers ?? []
  const count = data?.count ?? 0
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Seller applications</Heading>
        <Text size="small" className="text-ui-fg-subtle">Check each detail and document, then approve, ask for changes or reject. Oldest first.</Text>
      </div>
      <div className="px-6 py-4">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(0) }}>
          <Tabs.List>{TABS.map((s) => <Tabs.Trigger key={s} value={s}>{STATUS[s].label}</Tabs.Trigger>)}</Tabs.List>
        </Tabs>
      </div>
      {isLoading ? <Text className="px-6 py-8 text-ui-fg-subtle">Loading applications…</Text> : isError ? <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text> : rows.length === 0 ? <Text className="px-6 py-8 text-ui-fg-subtle">Nothing here.</Text> : (
        <>
          <Table>
            <Table.Header><Table.Row><Table.HeaderCell>Sent</Table.HeaderCell><Table.HeaderCell>Shop</Table.HeaderCell><Table.HeaderCell>Legal name</Table.HeaderCell><Table.HeaderCell>Place</Table.HeaderCell><Table.HeaderCell /></Table.Row></Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.id} className="cursor-pointer" onClick={() => navigate(`/seller-applications/${r.id}`)}>
                  <Table.Cell>{r.submitted_at ? when(r.submitted_at) : "–"}</Table.Cell>
                  <Table.Cell><Link to={`/seller-applications/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.display_name}</Link></Table.Cell>
                  <Table.Cell>{r.legal_name ?? "–"}</Table.Cell>
                  <Table.Cell>{[r.city, r.state].filter(Boolean).join(", ") || "–"}</Table.Cell>
                  <Table.Cell>{r.repeat_account.length > 0 && <StatusBadge color="red">Matches a suspended seller</StatusBadge>}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          {count > PAGE && <Table.Pagination count={count} pageSize={PAGE} pageIndex={page} pageCount={Math.ceil(count / PAGE)} canPreviousPage={page > 0} canNextPage={(page + 1) * PAGE < count} previousPage={() => setPage(page - 1)} nextPage={() => setPage(page + 1)} />}
        </>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Seller applications", icon: BuildingStorefront })

export default SellerApplicationsPage
