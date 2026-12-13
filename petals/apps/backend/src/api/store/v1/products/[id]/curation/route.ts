import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, getVariantAvailability, MedusaError } from "@medusajs/framework/utils"
import { CURATION_DEFAULTS, LOW_STOCK_AT } from "../../../../../../lib/curation"

/**
 * GET /store/v1/products/:id/curation: what the product page shows beyond
 * the product itself (#84): Mike's pick, why picked, size and fit, size
 * guide, returnable, ships in N days, the seller's name and city, "Only N
 * left" per variant, and "Pairs well with" (only products the shopper can
 * see). Only published products in the key's sales channels.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "sales_channels.id", "product_curation.*", "product_brand.name", "product_brand.handle", "seller.display_name", "seller.city", "variants.id", "variants.manage_inventory"],
    filters: { id: req.params.id, status: "published" },
  })
  const product = data[0]
  const channel = product?.sales_channels?.find((sc) => sc && channelIds.includes(sc.id))?.id
  if (!product || !channel) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")

  const c = (product.product_curation ?? {}) as Record<string, unknown>
  const curation = Object.fromEntries(Object.entries(CURATION_DEFAULTS).map(([k, d]) => [k, c[k] ?? d])) as typeof CURATION_DEFAULTS
  const { pairs_with_product_ids: pairIds, ...shown } = curation

  const tracked = (product.variants ?? []).filter((v) => v?.manage_inventory).map((v) => v!.id)
  const [availability, pairs] = await Promise.all([
    tracked.length ? getVariantAvailability(query, { variant_ids: tracked, sales_channel_id: channel }) : Promise.resolve({}),
    pairIds.length
      ? query
          .graph({
            entity: "product",
            fields: ["id", "handle", "title", "thumbnail", "sales_channels.id"],
            filters: { id: pairIds, status: "published" },
          })
          .then((r) => r.data)
      : Promise.resolve([]),
  ])
  const low_stock: Record<string, number> = {}
  for (const [variantId, a] of Object.entries(availability as Record<string, { availability: number | null }>)) {
    if (a.availability !== null && a.availability > 0 && a.availability <= LOW_STOCK_AT) low_stock[variantId] = a.availability
  }
  const seller = (product as { seller?: { display_name: string; city: string | null } | null }).seller
  const brand = (product as { product_brand?: { name: string; handle: string } | null }).product_brand
  res.json({
    curation: shown,
    brand: brand ? { name: brand.name, handle: brand.handle } : null,
    seller: seller ? { name: seller.display_name, city: seller.city } : null,
    low_stock,
    pairs_with: pairIds
      .map((id) => pairs.find((p) => p.id === id && p.sales_channels?.some((sc) => sc?.id === channel)))
      .filter(Boolean)
      .map((p) => ({ id: p!.id, handle: p!.handle, title: p!.title, thumbnail: p!.thumbnail })),
  })
}
