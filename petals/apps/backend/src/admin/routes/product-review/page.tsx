import { defineRouteConfig } from "@medusajs/admin-sdk"
import { CheckCircle } from "@medusajs/icons"
import { Container, Drawer, Heading, Table, Tabs, Text } from "@medusajs/ui"
import { useState } from "react"
import { Link } from "react-router-dom"
import { ReviewPanel } from "../../components/review-panel"
import {
  PAGE_SIZE,
  STATUS_LABEL,
  formatDate,
  formatPrice,
  useProductPreview,
  useQueue,
  type ListingStatus,
} from "../../lib/listings"

const TABS: ListingStatus[] = ["pending", "sent_back", "live", "inactive", "draft"]

/** /app/product-review: Mike's queue of products waiting for review (board #105). */
const ProductReviewPage = () => {
  const [status, setStatus] = useState<ListingStatus>("pending")
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const { data, isLoading, isError, error } = useQueue(status, page * PAGE_SIZE)
  const rows = data?.listings ?? []
  const count = data?.count ?? 0

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <Heading level="h1">Product review</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Products sellers sent for review. Only approved products are shown to shoppers.
        </Text>
      </div>
      <div className="px-6 py-4">
        <Tabs
          value={status}
          onValueChange={(v) => {
            setStatus(v as ListingStatus)
            setPage(0)
          }}
        >
          <Tabs.List>
            {TABS.map((t) => (
              <Tabs.Trigger key={t} value={t}>
                {STATUS_LABEL[t]}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </Tabs>
      </div>

      {isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading products…</Text>
      ) : isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text>
      ) : rows.length === 0 ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">
          {status === "pending" ? "Nothing waiting for review. You're all caught up." : `No products are ${STATUS_LABEL[status].toLowerCase()}.`}
        </Text>
      ) : (
        <>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Product</Table.HeaderCell>
                <Table.HeaderCell>Seller</Table.HeaderCell>
                <Table.HeaderCell>Sent for review</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.id} className="cursor-pointer" onClick={() => r.product && setOpen(r.product.id)}>
                  <Table.Cell>
                    <div className="flex items-center gap-x-3">
                      {r.product?.thumbnail ? (
                        <img src={r.product.thumbnail} alt="" className="h-10 w-8 rounded object-cover" />
                      ) : (
                        <div className="bg-ui-bg-component h-10 w-8 rounded" />
                      )}
                      <span>{r.product?.title ?? "Deleted product"}</span>
                    </div>
                  </Table.Cell>
                  <Table.Cell>{r.product?.seller?.display_name ?? "—"}</Table.Cell>
                  <Table.Cell>{formatDate(r.submitted_at)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          <Table.Pagination
            count={count}
            pageSize={PAGE_SIZE}
            pageIndex={page}
            pageCount={Math.max(1, Math.ceil(count / PAGE_SIZE))}
            canPreviousPage={page > 0}
            canNextPage={(page + 1) * PAGE_SIZE < count}
            previousPage={() => setPage((p) => p - 1)}
            nextPage={() => setPage((p) => p + 1)}
          />
        </>
      )}

      <Drawer open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>Review product</Drawer.Title>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
            {open && <ProductPreview productId={open} />}
            {open && <ReviewPanel productId={open} />}
          </Drawer.Body>
        </Drawer.Content>
      </Drawer>
    </Container>
  )
}

const ProductPreview = ({ productId }: { productId: string }) => {
  const { data, isLoading, isError } = useProductPreview(productId)
  if (isLoading) return <Text size="small" className="text-ui-fg-subtle">Loading product…</Text>
  if (isError || !data) return <Text size="small" className="text-ui-fg-error">Couldn't load this product.</Text>
  const p = data.product
  const photos = p.images?.length ? p.images : p.thumbnail ? [{ id: "thumb", url: p.thumbnail }] : []
  return (
    <div className="flex flex-col gap-y-3">
      <div>
        <Heading level="h2">{p.title}</Heading>
        {p.subtitle && <Text size="small" className="text-ui-fg-subtle">{p.subtitle}</Text>}
      </div>
      {photos.length > 0 ? (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((img) => (
            <img key={img.id} src={img.url} alt="" className="aspect-[4/5] w-full rounded object-cover" />
          ))}
        </div>
      ) : (
        <Text size="small" className="text-ui-fg-subtle">No photos yet.</Text>
      )}
      {p.description && <Text size="small" className="whitespace-pre-line">{p.description}</Text>}
      {p.categories?.length > 0 && (
        <Text size="small" className="text-ui-fg-subtle">Category: {p.categories.map((c) => c.name).join(", ")}</Text>
      )}
      <div className="flex flex-col gap-y-1">
        {p.variants?.map((v) => (
          <Text key={v.id} size="small">
            {v.title}
            {v.sku ? ` · ${v.sku}` : ""} · {v.prices?.map((pr) => formatPrice(pr.amount, pr.currency_code)).join(", ") || "no price"}
            <span className="text-ui-fg-subtle block">
              Packed: {v.weight ? `${v.weight} g` : "no weight"} · {v.length && v.width && v.height ? `${v.length} × ${v.width} × ${v.height} cm` : "no size"}
            </span>
          </Text>
        ))}
      </div>
      <Link to={`/products/${p.id}`} className="text-ui-fg-interactive text-small">
        Open the full product page
      </Link>
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Review queue",
  icon: CheckCircle,
  nested: "/products",
})

export default ProductReviewPage
