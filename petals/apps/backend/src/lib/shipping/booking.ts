import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"
import { STATE_NAMES } from "../indian-ids"
import type { PackageInfo } from "../order-care/package"
import { avoidedCouriersFor } from "./pincode-rules"
import type { Parcel } from "./provider"
import type { TrackedStatus } from "./status"

/* What a booking provider needs to send a courier for one packed package (EC-309). */

type Row = Record<string, any>
const no = (m: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, m)
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const stateName = (v: unknown) => {
  const code = text(v).toUpperCase().replace(/^IN-/, "")
  return STATE_NAMES[code] ?? text(v)
}

/** POST /seller/v1/orders/:id/courier: one of GET /seller/v1/orders/:id/couriers. */
export const SellerBookCourier = z.object({ provider: z.string().min(1).max(40), courier_id: z.string().min(1).max(40) }).strict()
export type SellerBookCourierType = z.infer<typeof SellerBookCourier>

/** POST /admin/v1/packages/:id/shipment/booking */
export const AdminBookCourier = z.object({ provider: z.string().min(1).max(40) }).strict()

/** The parcel to book, if it may be booked now: packed for our courier, and not being cancelled. */
export async function parcelToBook(container: MedusaContainer, pkg: PackageInfo, from: TrackedStatus): Promise<Parcel> {
  if (from === "placed" || from === "accepted") throw no("The seller hasn't packed this order yet.")
  if (from !== "ready_to_ship") throw no("This order has already moved on.")
  const tracking = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [[packing], [request], { data }, avoid] = await Promise.all([
    tracking.listPackagePackings({ order_id: pkg.order_id }, { take: 1 }),
    care.listPackageCancellations({ order_id: pkg.order_id, status: "requested" }, { take: 1, select: ["id"] }),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "created_at", "shipping_address.*", "items.id", "items.variant_sku", "seller.display_name", "seller.addresses.*"],
      filters: { id: pkg.order_id },
    }),
    avoidedCouriersFor(container, pkg.order_id),
  ])
  if (!packing) throw no("The box's size and weight are missing. The seller enters them when packing.")
  if (packing.method !== "platform") throw no("The seller ships this order with their own courier.")
  if (request) throw no("The shopper asked to cancel this order. Decide on that first.")
  const order = data[0] as Row
  const to = (order.shipping_address ?? {}) as Row
  const addresses = ((order.seller?.addresses ?? []) as Row[]).filter(Boolean)
  const pickup = addresses.find((a) => a.type === "pickup") ?? addresses.find((a) => a.type === "registered")
  if (!pickup) throw no("The seller has no pickup address.")
  const sku = new Map(((order.items ?? []) as Row[]).filter(Boolean).map((i) => [i.id as string, text(i.variant_sku)]))
  return {
    order_id: pkg.order_id,
    ordered_on: new Date(order.created_at).toISOString().slice(0, 10),
    from: {
      name: text(order.seller?.display_name) || text(pickup.contact_name),
      phone: text(pickup.phone),
      address_1: text(pickup.address_1),
      address_2: [text(pickup.address_2), text(pickup.landmark)].filter(Boolean).join(", ") || null,
      city: text(pickup.city),
      state: stateName(pickup.state),
      pincode: text(pickup.pincode),
    },
    to: {
      name: [text(to.first_name), text(to.last_name)].filter(Boolean).join(" "),
      phone: text(to.phone),
      address_1: text(to.address_1),
      address_2: [text(to.company), text(to.address_2)].filter(Boolean).join(", ") || null,
      city: text(to.city),
      state: stateName(to.province),
      pincode: text(to.postal_code),
    },
    box: { weight_g: packing.weight_g, length_cm: packing.length_cm, width_cm: packing.width_cm, height_cm: packing.height_cm },
    items: pkg.items.map((i) => ({ title: i.title, sku: sku.get(i.id) || i.id, quantity: i.quantity, unit_price: Math.round((i.total / i.quantity) * 100) / 100 })),
    value: pkg.allocation,
    cod: pkg.cod,
    avoid_couriers: avoid.couriers.map((c) => c.courier),
  }
}
