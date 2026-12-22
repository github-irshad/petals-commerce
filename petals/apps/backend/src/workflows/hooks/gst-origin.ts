import { updateOrderTaxLinesWorkflow, updateTaxLinesWorkflow, upsertTaxLinesWorkflow } from "@medusajs/medusa/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import type { MedusaContainer } from "@medusajs/framework/types"
import { cartDeliveryQuote } from "../../lib/delivery/cart"
import { gstOrigins, sellerStatesForProducts, type OriginItem } from "../../lib/gst-origin"

/**
 * GST supply origin per seller (#196). Medusa runs setTaxLineContext on the
 * server before it asks our GST provider for tax lines; what we return here
 * reaches the provider as additional_context.sbm_gst. Built only from the
 * cart's or order's own lines and our seller records.
 *
 * Carts are taxed through two workflows: updateTaxLinesWorkflow (whole cart)
 * and upsertTaxLinesWorkflow (only the lines just added or changed, e.g. the
 * delivery method). Both get the same origins, worked out from the whole cart.
 */
type CartLike = { id?: string; items?: (OriginItem | null)[] | null } | null | undefined

async function cartOrigins(container: MedusaContainer, cart: CartLike, items: unknown, shippingMethods: unknown) {
  const present = <T>(list: unknown) => ((list ?? []) as (T | null)[]).filter((x): x is T => !!x)
  const changed = present<OriginItem>(items)
  const all = cart?.items?.length ? present<OriginItem>(cart.items) : changed
  const lines = [...new Map([...all, ...changed].map((i) => [i.id, i])).values()]
  const methods = present<{ id: string }>(shippingMethods)
  const states = await sellerStatesForProducts(container, lines.map((i) => i.product_id))
  // Delivery is charged per seller package: weight each seller by its own charge.
  let packageCharges: Map<string, number> | undefined
  if (methods.length && cart?.id) {
    const quote = await cartDeliveryQuote(container, cart.id)
    if (quote.deliverable) {
      packageCharges = new Map(quote.packages.map((p) => [p.seller_id ?? "none", p.deliverable ? p.amount : 0]))
    }
  }
  return gstOrigins(all.length ? all : lines, methods, states, packageCharges, lines)
}

updateTaxLinesWorkflow.hooks.setTaxLineContext(async ({ cart, items, shipping_methods }, { container }) => {
  return new StepResponse({ sbm_gst: await cartOrigins(container as MedusaContainer, cart as CartLike, items, shipping_methods) })
})

upsertTaxLinesWorkflow.hooks.setTaxLineContext(async ({ cart, items, shipping_methods }, { container }) => {
  return new StepResponse({ sbm_gst: await cartOrigins(container as MedusaContainer, cart as CartLike, items, shipping_methods) })
})

updateOrderTaxLinesWorkflow.hooks.setTaxLineContext(async ({ items, shipping_methods }, { container }) => {
  const lines = ((items ?? []) as (OriginItem | null)[]).filter((i): i is OriginItem => !!i)
  const states = await sellerStatesForProducts(container as MedusaContainer, lines.map((i) => i.product_id))
  const methods = ((shipping_methods ?? []) as ({ id: string } | null)[]).filter((m): m is { id: string } => !!m)
  return new StepResponse({ sbm_gst: gstOrigins(lines, methods, states) })
})
