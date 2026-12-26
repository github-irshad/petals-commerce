import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"
import { deliveryRulesFor } from "../delivery"
import { packageWeight, type PackageItem } from "../delivery/provider"
import { drawDocument, pdfBytes } from "../invoicing/pdf"
import { issuePackageInvoice, packageDocuments } from "../invoicing/issue"
import { loadPackage } from "../order-care/package"
import { MAX_SIDE_CM, MAX_WEIGHT_G, PackageFields } from "../package-size"
import { ownSellerOrder } from "../seller-orders"
import type { PackageStatus } from "../shopper-orders"
import { drawLabel, printable, type LabelContent } from "./label"
import { SelfShipDetails } from "./provider"
import { loadShipment } from "./package-shipment"

/*
 * Pack and ship (#115, lifecycles §2 accepted → ready to ship → shipped):
 * the packed box, who ships it, the label with the invoice, and what the
 * seller gets. The seller sees the delivery address only from packing until
 * it is delivered, because the label needs it (docs/architecture.md).
 */

type Row = Record<string, any>

export const SHIP_METHODS = ["platform", "self_ship"] as const
export type ShipMethod = (typeof SHIP_METHODS)[number]

/** POST /seller/v1/orders/:id/pack body: every measurement is needed, the box is closed. */
export const SellerPackOrder = z
  .object({
    method: z.enum(SHIP_METHODS),
    weight: PackageFields.weight.unwrap(),
    length: PackageFields.length.unwrap(),
    width: PackageFields.width.unwrap(),
    height: PackageFields.height.unwrap(),
  })
  .strict()
export type SellerPackOrderType = z.infer<typeof SellerPackOrder>

/** POST /seller/v1/orders/:id/ship body: the seller's own courier. */
export const SellerShipOrder = SelfShipDetails
export type SellerShipOrderType = z.infer<typeof SellerShipOrder>

/** What a courier charges for: the higher of the actual and the volumetric weight, in grams. */
export function chargeableWeight(box: { weight: number; length: number; width: number; height: number }, divisor: number) {
  return Math.max(box.weight, Math.ceil((box.length * box.width * box.height * 1000) / divisor))
}

/** A starting point from the products' saved sizes: weights added, items stacked. Null where a size is missing. */
export function suggestedBox(items: PackageItem[]) {
  const all = (k: "weight" | "length" | "width" | "height") => items.length > 0 && items.every((i) => Number(i[k]) > 0)
  const cap = (n: number, max: number) => Math.min(Math.ceil(n), max)
  const sides = all("length") && all("width") && all("height")
  return {
    weight: all("weight") ? cap(items.reduce((a, i) => a + Number(i.weight) * i.quantity, 0), MAX_WEIGHT_G) : null,
    length: sides ? cap(Math.max(...items.map((i) => Number(i.length))), MAX_SIDE_CM) : null,
    width: sides ? cap(Math.max(...items.map((i) => Number(i.width))), MAX_SIDE_CM) : null,
    height: sides ? cap(items.reduce((a, i) => a + Number(i.height) * i.quantity, 0), MAX_SIDE_CM) : null,
  }
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** What the seller gets for the order, from the fees frozen when it was placed (#202). TCS is taken at payout. */
export function sellerEarnings(itemTotal: number, t: { commission_percent: number; fixed_fee: number; fee_gst_percent: number }) {
  const commission = round2((itemTotal * t.commission_percent) / 100)
  const fixed = round2(t.fixed_fee)
  const gst = round2(((commission + fixed) * t.fee_gst_percent) / 100)
  return {
    sale_price: round2(itemTotal),
    commission_percent: t.commission_percent,
    commission,
    fixed_fee: fixed,
    fee_gst_percent: t.fee_gst_percent,
    fee_gst: gst,
    you_get: round2(itemTotal - commission - fixed - gst),
  }
}

/** The address is the seller's to see only while the parcel is on its way. */
const ADDRESS_VISIBLE: PackageStatus[] = ["packed", "shipped", "out_for_delivery", "delivery_failed"]

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)

const ORDER_FIELDS = [
  "id",
  "sales_channel_id",
  "shipping_address.first_name",
  "shipping_address.last_name",
  "shipping_address.company",
  "shipping_address.address_1",
  "shipping_address.address_2",
  "shipping_address.city",
  "shipping_address.province",
  "shipping_address.postal_code",
  "shipping_address.phone",
  "items.id",
  "items.quantity",
  "items.variant.weight",
  "items.variant.length",
  "items.variant.width",
  "items.variant.height",
  "seller.id",
  "seller.display_name",
  "seller.gstin_encrypted",
  "seller.addresses.type",
  "seller.addresses.address_1",
  "seller.addresses.address_2",
  "seller.addresses.city",
  "seller.addresses.state",
  "seller.addresses.pincode",
]

async function loadPacking(container: MedusaContainer, orderId: string) {
  const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const [row] = await svc.listPackagePackings({ order_id: orderId }, { take: 1 })
  return row ?? null
}

/** The brand's delivery rules for the order's own sales channel. */
export async function rulesForOrder(container: MedusaContainer, orderId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "sales_channel_id"], filters: { id: orderId } })
  const channel = (data[0] as Row | undefined)?.sales_channel_id as string | undefined
  return (await deliveryRulesFor(container, channel ? [channel] : [])).rules
}

const packingView = (p: Row) => ({
  method: p.method as ShipMethod,
  weight: Number(p.weight_g),
  length: Number(p.length_cm),
  width: Number(p.width_cm),
  height: Number(p.height_cm),
  chargeable_weight: Number(p.chargeable_g),
  packed_at: new Date(p.packed_at).toISOString(),
})

async function loadSellerPack(container: MedusaContainer, sellerId: string, orderId: string) {
  // Ownership first: a 404 for anyone else's order.
  const order = await ownSellerOrder(container, sellerId, orderId)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [{ data }, packing, pkg, [terms]] = await Promise.all([
    query.graph({ entity: "order", fields: ORDER_FIELDS, filters: { id: order.order_id } }),
    loadPacking(container, order.order_id),
    loadPackage(container, order.order_id),
    groups.listOrderTerms({ order_id: order.order_id }, { take: 1 }),
  ])
  const row = data[0] as Row | undefined
  if (!row || !pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  const a = (row.shipping_address ?? {}) as Row
  const shipTo = ADDRESS_VISIBLE.includes(order.status)
    ? {
        name: [text(a.first_name), text(a.last_name)].filter(Boolean).join(" "),
        company: text(a.company),
        address_1: text(a.address_1),
        address_2: text(a.address_2),
        city: text(a.city),
        state: text(a.province)?.toUpperCase().replace(/^IN-/, "") ?? null,
        postal_code: text(a.postal_code),
        phone: text(a.phone),
      }
    : null
  return { order, row, packing, pkg, terms, shipTo }
}

/** GET /seller/v1/orders/:id: everything the pack and ship page shows. */
export async function sellerPackView(container: MedusaContainer, sellerId: string, orderId: string) {
  const { order, row, packing, pkg, terms, shipTo } = await loadSellerPack(container, sellerId, orderId)
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [{ rules }, shipment, requests] = await Promise.all([
    deliveryRulesFor(container, row.sales_channel_id ? [row.sales_channel_id] : []),
    loadShipment(container, order.order_id),
    care.listPackageCancellations({ order_id: order.order_id, status: "requested" }, { take: 1, select: ["id"] }),
  ])
  const boxes: PackageItem[] = ((row.items ?? []) as Row[]).filter(Boolean).map((i) => ({ quantity: Number(i.quantity), weight: i.variant?.weight, length: i.variant?.length, width: i.variant?.width, height: i.variant?.height }))
  const cancelRequested = requests.length > 0
  return {
    order,
    packing: packing ? packingView(packing) : null,
    suggested: suggestedBox(boxes),
    // What delivery was priced on at checkout, so a much heavier box is no surprise.
    expected_weight: packageWeight(boxes, rules),
    volumetric_divisor: rules.volumetric_divisor,
    max_weight: rules.max_package_g,
    can_self_ship: !order.cod,
    can_pack: order.status === "accepted" || order.status === "packed",
    can_ship: order.status === "packed" && packing?.method === "self_ship" && !cancelRequested,
    cancel_requested: cancelRequested,
    ship_to: shipTo,
    // The label prints Latin letters only; anything else is written by hand from the address above.
    address_prints: shipTo ? Object.values(shipTo).every((v) => !v || printable(v)) : null,
    has_gstin: !!row.seller?.gstin_encrypted,
    shipment: shipment ? { courier_name: shipment.courier_name as string, awb: shipment.awb as string, tracking_url: (shipment.tracking_url as string | null) || null } : null,
    earnings: terms
      ? sellerEarnings(pkg.items.reduce((s, i) => s + i.total, 0), { commission_percent: Number(terms.commission_percent), fixed_fee: Number(terms.fixed_fee), fee_gst_percent: Number(terms.fee_gst_percent) })
      : null,
  }
}

/**
 * The label and GST invoice as one PDF, printed once the order is packed.
 * The invoice goes in the box, so it is issued here if it wasn't yet
 * (otherwise when it ships). Without a GSTIN there is only the label.
 */
export async function packageLabelPdf(container: MedusaContainer, sellerId: string, orderId: string) {
  const { order, row, packing, pkg, shipTo } = await loadSellerPack(container, sellerId, orderId)
  if (!shipTo) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, order.status === "placed" || order.status === "accepted" ? "Pack this order first, then print its label." : "The label is no longer available for this order.")
  }
  let { invoice } = await packageDocuments(container, order.order_id)
  if (!invoice && row.seller?.gstin_encrypted) invoice = await issuePackageInvoice(container, order.order_id)
  const pickup = ((row.seller?.addresses ?? []) as Row[]).find((x) => x?.type === "pickup") ?? ((row.seller?.addresses ?? []) as Row[]).find((x) => x?.type === "registered")
  const label: LabelContent = {
    number: order.number ?? order.order_id,
    to: shipTo,
    from: {
      name: String(row.seller?.display_name ?? "Seller"),
      lines: pickup ? [pickup.address_1, pickup.address_2, [pickup.city, pickup.state, pickup.pincode].filter(Boolean).join(" ")].filter(Boolean).map(String) : [],
    },
    // Cash on delivery: the courier collects this package's whole share.
    collect: order.cod ? pkg.allocation : null,
    box: packing ? packingView(packing) : null,
    items: order.items.map((i) => ({ title: [i.title, i.variant].filter(Boolean).join(", "), sku: i.sku, quantity: i.quantity })),
  }
  const pdf = await pdfBytes({ Title: `Label ${printable(label.number) ? label.number : ""}`.trim() }, (doc) => {
    drawLabel(doc, label)
    if (!invoice) return
    doc.addPage()
    drawDocument(doc, invoice.content)
  })
  return { pdf, number: label.number }
}
