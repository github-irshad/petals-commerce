import { defineRouteConfig } from "@medusajs/admin-sdk"
import { BuildingStorefront } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Table, Text } from "@medusajs/ui"
import { useNavigate } from "react-router-dom"
import { legalGaps } from "../../../../lib/brand-legal"
import { useBrandConfigs } from "../../../lib/brand-configs"

/** Settings → Brands: each brand's settings (board #194). */
const BrandsPage = () => {
  const navigate = useNavigate()
  const { data, isLoading, isError, error } = useBrandConfigs()
  const brands = data?.brand_configs ?? []
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Brands</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Return window, legal details, support contacts, grievance officer and cash on delivery for each brand.
        </Text>
      </div>
      {isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading brands…</Text>
      ) : isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text>
      ) : brands.length === 0 ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">No brands yet. They are created by the setup scripts.</Text>
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Brand</Table.HeaderCell>
              <Table.HeaderCell>Sales channel</Table.HeaderCell>
              <Table.HeaderCell>Return window</Table.HeaderCell>
              <Table.HeaderCell>Cash on delivery</Table.HeaderCell>
              <Table.HeaderCell>Legal details</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {brands.map((b) => {
              const gaps = legalGaps(b).length
              return (
                <Table.Row key={b.id} className="cursor-pointer" onClick={() => navigate(`/settings/brands/${b.id}`)}>
                  <Table.Cell>{b.name}</Table.Cell>
                  <Table.Cell>{b.sales_channel?.name ?? "—"}</Table.Cell>
                  <Table.Cell>{b.return_window_days === 0 ? "No returns" : `${b.return_window_days} days`}</Table.Cell>
                  <Table.Cell>
                    <StatusBadge color={b.cod_enabled ? "green" : "grey"}>{b.cod_enabled ? "On" : "Off"}</StatusBadge>
                  </Table.Cell>
                  <Table.Cell>
                    <StatusBadge color={gaps ? "orange" : "green"}>{gaps ? `${gaps} to fill in` : "Complete"}</StatusBadge>
                  </Table.Cell>
                </Table.Row>
              )
            })}
          </Table.Body>
        </Table>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Brands", icon: BuildingStorefront })

export default BrandsPage
