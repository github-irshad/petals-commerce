import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, getVariantAvailability, MedusaError } from "@medusajs/framework/utils"
import { CURATION_DEFAULTS, LOW_STOCK_AT } from "../../../../../../lib/curation"
import { BASE_PRICE_FIELDS, isBasePrice } from "../../../../../../lib/listing"
import { loadLabReportState, publicLabReport } from "../../../../../../lib/lab-report"
import { awayUntil, parseDispatchSettings, readyDays, type Vacation } from "../../../../../../lib/dispatch"
import { nextBestBefore } from "../../../../../../lib/batches"
import { wasPrices } from "../../../../../../lib/price-history"
import { PUBLIC_SELLER_FIELDS, publicSellerDetails, type PublicSellerSource } from "../../../../../../lib/seller-public"


/** The label details a shopper must see (Legal Metrology rules 6(1), 6(10)); never internal fields. */
function publicDeclaration(p: { product_declaration?: Record<string, any> | null }) {
  const d = p.product_declaration
  if (!d) return null
  return {
    generic_name: d.generic_name ?? null,
    manufacturer: d.manufacturer ?? null,
    packer: d.packer ?? null,
    importer: d.importer ?? null,
    country_of_origin: d.country_of_origin ?? null,
    net_quantity: d.net_quantity ?? null,
    mrp: d.mrp ?? null,
    consumer_care: d.consumer_care ?? null,
    manufactured_on: d.manufactured_on ?? null,
    dimensions: d.dimensions ?? null,
    // E-Commerce Rules 5(3)(c) (EC-285)
    warranty: d.warranty ?? null,
  }
}

/**
 * GET /store/v1/products/:id/curation: what the product page shows beyond
 * the product itself (#84): Mike's pick, why picked, size and fit, size
 * guide, returnable, ships in N days, the seller's name, city and legal details (#281), "Only N
 * left" and the old price of a sale per variant, and "Pairs well with" (only products the shopper can
 * see). Only published products in the key's sales channels.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "sales_channels.id",
      "product_curation.*",
      "product_brand.name",
      "product_brand.handle",
      ...PUBLIC_SELLER_FIELDS,
      "seller.city",
      "seller.dispatch_settings",
      "seller.status",
      "seller.vacation_from",
      "seller.vacation_until",
      "variants.id",
      "variants.manage_inventory",
      // Legal Metrology: what an e-commerce product page must show (#29, #149)
      "product_declaration.*",
      // Skin and hair care: the batch that ships next decides "Best before" (#110, #151)
      "variants.batches.expires_at",
      "variants.batches.quantity",
      "variants.batches.status",
    ],
    filters: { id: req.params.id, status: "published" },
  })
  const product = data[0]
  const channel = product?.sales_channels?.find((sc) => sc && channelIds.includes(sc.id))?.id
  if (!product || !channel) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")

  const c = (product.product_curation ?? {}) as Record<string, unknown>
  const curation = Object.fromEntries(Object.entries(CURATION_DEFAULTS).map(([k, d]) => [k, c[k] ?? d])) as typeof CURATION_DEFAULTS
  const { pairs_with_product_ids: pairIds, ...shown } = curation

  const tracked = (product.variants ?? []).filter((v) => v?.manage_inventory).map((v) => v!.id)
  const [availability, pairs, lab, was_prices] = await Promise.all([
    tracked.length ? getVariantAvailability(query, { variant_ids: tracked, sales_channel_id: channel }) : Promise.resolve({}),
    pairIds.length
      ? query
          .graph({
            entity: "product",
            fields: ["id", "handle", "title", "thumbnail", "sales_channels.id", "product_brand.name", "categories.name", "categories.is_active", "categories.is_internal", "product_curation.why_picked", "seller.status", "seller.vacation_from", "seller.vacation_until", "variants.id", ...BASE_PRICE_FIELDS],
            filters: { id: pairIds, status: "published" },
          })
          .then((r) => r.data)
      : Promise.resolve([]),
    loadLabReportState(req.scope, product.id),
    wasPrices(req.scope, (product.variants ?? []).flatMap((v) => (v ? [v.id] : []))),
  ])
  const low_stock: Record<string, number> = {}
  for (const [variantId, a] of Object.entries(availability as Record<string, { availability: number | null }>)) {
    if (a.availability !== null && a.availability > 0 && a.availability <= LOW_STOCK_AT) low_stock[variantId] = a.availability
  }
  const seller = (product as { seller?: { display_name: string; city: string | null; dispatch_settings?: unknown; status?: string | null; vacation_from?: string | null; vacation_until?: string | null } | null }).seller
  const brand = (product as { product_brand?: { name: string; handle: string } | null }).product_brand
  res.json({
    // "Ships in" is the slower of the product and the seller's packing time, as at checkout (#116).
    curation: { ...shown, ships_in_days: readyDays(c.ships_in_days as number | undefined, parseDispatchSettings(seller?.dispatch_settings)) },
    brand: brand ? { name: brand.name, handle: brand.handle } : null,
    seller: seller ? { name: seller.display_name, city: seller.city, away_until: awayUntil(seller), details: publicSellerDetails(seller as PublicSellerSource, req.scope.resolve(ContainerRegistrationKeys.LOGGER)) } : null,
    low_stock,
    // The old price each sale price may show (#280)
    was_prices,
    pairs_with: pairIds
      .map((id) => pairs.find((p) => p.id === id && p.sales_channels?.some((sc) => sc?.id === channel) && !awayUntil((p as { seller?: Vacation | null }).seller)))
      .filter(Boolean)
      .map((p) => {
        const x = p as any
        const prices = (x.variants ?? []).flatMap((v: any) => (v?.prices ?? []).filter((pr: any) => isBasePrice(pr) && pr.currency_code === "inr").map((pr: any) => Number(pr.amount)))
        return {
          id: x.id,
          handle: x.handle,
          title: x.title,
          thumbnail: x.thumbnail,
          brand: x.product_brand?.name ?? null,
          category: (x.categories ?? []).find((c: any) => c?.is_active && !c?.is_internal)?.name ?? null,
          why_picked: x.product_curation?.why_picked ?? null,
          price: prices.length ? Math.min(...prices) : null,
        }
      }),
    declaration: publicDeclaration(product as never),
    // "beauty" when the category needs a lab report (skin and hair care): the page shows the lab block and key facts.
    layout: lab.required ? "beauty" : "standard",
    lab_report: publicLabReport(lab.report),
    best_before: nextBestBefore(product as never),
  })
}
