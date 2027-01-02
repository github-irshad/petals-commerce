import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, StatusBadge, Switch, Table, Text, toast } from "@medusajs/ui"
import { Link } from "react-router-dom"
import { categoryState, useShopCategories, useShowCategory, type ShopCategory } from "../../lib/shop-categories"

function Row({ c }: { c: ShopCategory }) {
  const show = useShowCategory()
  const state = categoryState(c)
  return (
    <Table.Row>
      <Table.Cell>
        <Link to={`/categories/${c.id}`} className="text-ui-fg-interactive hover:underline">{c.name}</Link>
      </Table.Cell>
      <Table.Cell>{c.product_count}</Table.Cell>
      <Table.Cell>
        <StatusBadge color={state.color}>{state.text}</StatusBadge>
      </Table.Cell>
      <Table.Cell>
        <Switch
          aria-label={`Show ${c.name} in the shop`}
          checked={!c.hidden}
          disabled={show.isPending || !c.available}
          onCheckedChange={(shown) =>
            show.mutate(
              { id: c.id, shown },
              {
                onSuccess: () => toast.success(!shown ? `${c.name} is hidden from the menus.` : c.product_count ? `${c.name} is on the menus.` : `${c.name} will show once it has a live product.`),
                onError: (e) => toast.error((e as Error).message),
              }
            )
          }
        />
      </Table.Cell>
    </Table.Row>
  )
}

/** /app/shop-categories: which categories the shop's menus show (#295). */
const ShopCategoriesPage = () => {
  const { data, isLoading, isError, refetch } = useShopCategories()
  return (
    <Container className="p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading>Shop categories</Heading>
        <Text size="small" className="max-w-2xl text-ui-fg-subtle">
          A category appears in the shop by itself once it has a product shoppers can see. Switch it off to keep it out of the top bar, phone menu and homepage. Its products stay on sale, and shoppers still find it in the search filter and the footer. Changes reach the shop in a minute or two.
        </Text>
      </div>
      {isLoading ? (
        <Text size="small" className="px-6 pb-6 text-ui-fg-subtle">Loading categories…</Text>
      ) : isError || !data ? (
        <div className="flex items-center gap-x-3 px-6 pb-6">
          <Text size="small" className="text-ui-fg-subtle">Couldn&apos;t load the categories.</Text>
          <Button size="small" variant="secondary" onClick={() => refetch()}>Try again</Button>
        </div>
      ) : !data.categories.length ? (
        <Text size="small" className="px-6 pb-6 text-ui-fg-subtle">No categories yet.</Text>
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Category</Table.HeaderCell>
              <Table.HeaderCell>Live products</Table.HeaderCell>
              <Table.HeaderCell>In the shop now</Table.HeaderCell>
              <Table.HeaderCell>Show</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {data.categories.map((c) => (
              <Row key={c.id} c={c} />
            ))}
          </Table.Body>
        </Table>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Shop categories", nested: "/products" })

export default ShopCategoriesPage
