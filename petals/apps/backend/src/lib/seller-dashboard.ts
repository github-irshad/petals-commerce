import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { POLICY_MODULE } from "../modules/policy"
import type PolicyModuleService from "../modules/policy/service"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { sellerReturnCounts } from "./order-care/seller-returns"
import { sellerStandards } from "./seller-health"
import { sellerOrderCounts } from "./seller-orders"
import { findSellerStockLocation } from "./seller-stock-location"

/** Low-stock warning at or below this many sellable units. */
export const SELLER_LOW_STOCK_AT = 3

export type DashboardTodo = {
  kind: "health" | "agreement" | "new_orders" | "returns" | "to_ship" | "sent_back" | "low_stock" | "package_size" | "drafts"
  title: string
  text: string
  product_id?: string
  urgent: boolean
}

// The seller's own, not-deleted products with their review status.
const OWN = `
  from seller_seller_product_product sp
  join product p on p.id = sp.product_id and p.deleted_at is null
  left join product_product_product_approval_listing pl on pl.product_id = p.id and pl.deleted_at is null
  left join listing l on l.id = pl.listing_id and l.deleted_at is null
  where sp.seller_id = ? and sp.deleted_at is null`

const LOW_STOCK = `
  select p.id as product_id, p.title, pv.title as variant_title,
         (il.stocked_quantity - il.reserved_quantity)::int as available
  from seller_seller_product_product sp
  join product p on p.id = sp.product_id and p.deleted_at is null
  join product_product_product_approval_listing pl on pl.product_id = p.id and pl.deleted_at is null
  join listing l on l.id = pl.listing_id and l.deleted_at is null and l.status = 'live'
  join product_variant pv on pv.product_id = p.id and pv.deleted_at is null and pv.manage_inventory
  join product_variant_inventory_item pvi on pvi.variant_id = pv.id and pvi.deleted_at is null
  join inventory_level il on il.inventory_item_id = pvi.inventory_item_id and il.deleted_at is null and il.location_id = ?
  where sp.seller_id = ? and sp.deleted_at is null and il.stocked_quantity - il.reserved_quantity <= ?
  order by available, p.title
  limit 6`

// Live variants with no packed weight or size: delivery guesses their weight (#207).
const NO_PACKAGE = `
  select count(distinct p.id)::int as n
  from seller_seller_product_product sp
  join product p on p.id = sp.product_id and p.deleted_at is null
  join product_product_product_approval_listing pl on pl.product_id = p.id and pl.deleted_at is null
  join listing l on l.id = pl.listing_id and l.deleted_at is null and l.status = 'live'
  join product_variant pv on pv.product_id = p.id and pv.deleted_at is null
  where sp.seller_id = ? and sp.deleted_at is null
    and not coalesce(pv.weight > 0 and pv.length > 0 and pv.width > 0 and pv.height > 0, false)`

/**
 * Seller Centre home (board #107): the seller's catalogue numbers and what
 * needs them today. Every query filters by the signed-in seller and is
 * parameterised. Payouts arrive with their sprint; until then next_payout is
 * null and the page says so.
 */
export async function getSellerDashboard(container: MedusaContainer, sellerId: string) {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const policies: PolicyModuleService = container.resolve(POLICY_MODULE)
  const locationId = await findSellerStockLocation(container, sellerId)

  const [seller, counts, sentBack, low, current, signed, orders, noPackage, returns, standards] = await Promise.all([
    sellers.retrieveSeller(sellerId, { select: ["display_name", "city", "status"] }),
    knex.raw(`select coalesce(l.status, 'draft') as status, count(*)::int as n ${OWN} group by 1`, [sellerId]),
    knex.raw(`select p.id, p.title, l.sent_back_reason ${OWN} and l.status = 'sent_back' order by l.reviewed_at desc nulls last limit 5`, [sellerId]),
    locationId ? knex.raw(LOW_STOCK, [locationId, sellerId, SELLER_LOW_STOCK_AT]) : Promise.resolve({ rows: [] }),
    policies.currentVersion("seller_agreement"),
    sellers.listSellerAgreements({ seller_id: sellerId }, { order: { signed_at: "DESC" }, take: 1, select: ["version"] }),
    sellerOrderCounts(container, sellerId),
    knex.raw(NO_PACKAGE, [sellerId]),
    sellerReturnCounts(container, sellerId),
    sellerStandards(container, sellerId),
  ])

  const products = { draft: 0, pending: 0, live: 0, sent_back: 0, inactive: 0 } as Record<string, number>
  for (const r of counts.rows as { status: string; n: number }[]) products[r.status] = (products[r.status] ?? 0) + r.n
  const total = Object.values(products).reduce((a, b) => a + b, 0)

  const todos: DashboardTodo[] = []
  if (current && signed[0]?.version !== current.version) {
    todos.push({ kind: "agreement", title: "Sign the updated seller agreement", text: `Version ${current.version} is in force. Read and accept it to keep selling.`, urgent: true })
  }
  if (seller.status === "restricted" || seller.status === "paused") {
    todos.push({ kind: "health", title: seller.status === "paused" ? "Your account is paused" : "You can't add new products", text: "See which number slipped and what to do.", urgent: true })
  }
  if (orders.new > 0) {
    todos.push({ kind: "new_orders", title: `Accept ${orders.new} new order${orders.new === 1 ? "" : "s"}`, text: "Orders you don't accept in time are cancelled and refunded.", urgent: true })
  }
  if (returns.to_review > 0) {
    todos.push({ kind: "returns", title: `Answer ${returns.to_review} return request${returns.to_review === 1 ? "" : "s"}`, text: "Reply within 24 hours, or our team decides.", urgent: true })
  }
  const toShip = orders.to_pack + orders.ready_to_ship
  if (toShip > 0) {
    todos.push({ kind: "to_ship", title: `${toShip} order${toShip === 1 ? "" : "s"} to ship`, text: "Pack them before their dispatch time.", urgent: false })
  }
  for (const r of sentBack.rows as { id: string; title: string; sent_back_reason: string | null }[]) {
    todos.push({ kind: "sent_back", title: `Mike sent back "${r.title}"`, text: r.sent_back_reason ?? "Open it to see what to change.", product_id: r.id, urgent: true })
  }
  const lowRows = low.rows as { product_id: string; title: string; variant_title: string; available: number }[]
  for (const r of lowRows.slice(0, 5)) {
    todos.push({
      kind: "low_stock",
      title: r.available > 0 ? `Only ${r.available} left: ${r.title}` : `Out of stock: ${r.title}`,
      text: `${r.variant_title}. Add stock so shoppers can keep buying it.`,
      product_id: r.product_id,
      urgent: r.available === 0,
    })
  }
  const unsized = (noPackage.rows as { n: number }[])[0]?.n ?? 0
  if (unsized > 0) {
    todos.push({ kind: "package_size", title: `Add package weight and size to ${unsized} product${unsized === 1 ? "" : "s"}`, text: "Until then delivery is charged on an estimate, which may not match what the courier bills.", urgent: false })
  }
  if (products.draft > 0) {
    todos.push({ kind: "drafts", title: `${products.draft} draft${products.draft === 1 ? "" : "s"} not sent for review`, text: "Finish the details and send them to Mike.", urgent: false })
  }

  return {
    seller: { name: seller.display_name, city: seller.city, status: seller.status },
    products: { ...products, total },
    orders,
    todos,
    returns,
    // Arrives with the payout ledger (#121).
    next_payout: null,
    standards,
  }
}
