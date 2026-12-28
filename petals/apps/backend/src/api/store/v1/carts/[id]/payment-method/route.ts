import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createPaymentCollectionForCartWorkflow, createPaymentSessionsWorkflow, deletePaymentSessionsWorkflow, updateCartWorkflow } from "@medusajs/medusa/core-flows"
import { COD_PROVIDER_ID, codEligibility, isOnCod, ownOpenCart, PAYMENT_CHOICE_KEY } from "../../../../../../lib/cod"
import { cartDeliveryQuote } from "../../../../../../lib/delivery/cart"
import { syncRefusalCharges } from "../../../../../../lib/order-care/refusals"
import { couponProblem } from "../../../../../../lib/discounts"

/**
 * POST /store/v1/carts/:id/payment-method { method: "cod" | "online" } (#89).
 *
 * "cod": only when the bag can use cash on delivery (src/lib/cod.ts). Puts
 * the bag on COD, so Standard delivery is re-priced with the COD fee, then
 * makes the bag's COD payment session for the new total. Medusa's own
 * payment-session route refuses COD (src/api/payment-guard.ts), so this is
 * the only way in.
 * "online": takes the bag off COD (the fee goes) before an online payment.
 * The signed-in owner's open bag only.
 */
export async function POST(req: AuthenticatedMedusaRequest<{ method: "cod" | "online" }>, res: MedusaResponse) {
  const channelIds = (req as unknown as { publishable_key_context?: { sales_channel_ids?: string[] } }).publishable_key_context?.sales_channel_ids ?? []
  const me = req.auth_context?.actor_type === "customer" ? req.auth_context.actor_id : null
  const cart = await ownOpenCart(req.scope, req.params.id, me, channelIds)
  const { method } = req.validatedBody
  await syncRefusalCharges(req.scope, cart.id)

  if (method === "cod") {
    const coupon = await couponProblem(req.scope, cart.id)
    if (coupon) {
      res.status(400).json({ type: "not_allowed", message: coupon })
      return
    }
    const quote = await cartDeliveryQuote(req.scope, cart.id)
    const cod = await codEligibility(req.scope, cart.id, quote.deliverable)
    if (!cod.available) {
      res.status(400).json({ type: "not_allowed", message: cod.reasons[0]?.message ?? "Cash on delivery isn't available for this order.", cod })
      return
    }
    // Re-prices Standard delivery with the fee (cart refresh) and resets the payment collection to the new total.
    if (!isOnCod(cart.metadata)) await updateCartWorkflow(req.scope).run({ input: { id: cart.id, metadata: { ...(cart.metadata ?? {}), [PAYMENT_CHOICE_KEY]: "cod" } } })
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const collectionOf = async () =>
      ((await query.graph({ entity: "cart", fields: ["payment_collection.id"], filters: { id: cart.id } })).data[0] as { payment_collection?: { id: string } | null } | undefined)?.payment_collection?.id
    let collectionId = await collectionOf()
    if (!collectionId) {
      await createPaymentCollectionForCartWorkflow(req.scope).run({ input: { cart_id: cart.id } })
      collectionId = await collectionOf()
    }
    // One session per bag: this replaces any online one.
    await createPaymentSessionsWorkflow(req.scope).run({ input: { payment_collection_id: collectionId!, provider_id: COD_PROVIDER_ID } })
  } else {
    if (isOnCod(cart.metadata)) {
      // "" removes the key whether Medusa merges or replaces metadata.
      await updateCartWorkflow(req.scope).run({ input: { id: cart.id, metadata: { ...(cart.metadata ?? {}), [PAYMENT_CHOICE_KEY]: "" } } })
    }
    // No COD session is left on a bag paying online.
    const { data: rows } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["payment_collection.payment_sessions.id", "payment_collection.payment_sessions.provider_id"], filters: { id: cart.id } })
    const codSessions = (((rows[0] as { payment_collection?: { payment_sessions?: ({ id: string; provider_id?: string } | null)[] } | null } | undefined)?.payment_collection?.payment_sessions ?? []) as ({ id: string; provider_id?: string } | null)[])
      .filter((s): s is { id: string; provider_id?: string } => s?.provider_id === COD_PROVIDER_ID)
      .map((s) => s.id)
    if (codSessions.length) await deletePaymentSessionsWorkflow(req.scope).run({ input: { ids: codSessions } })
  }

  const quote = await cartDeliveryQuote(req.scope, cart.id)
  const cod = await codEligibility(req.scope, cart.id, quote.deliverable)
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["id", "total", "shipping_total"], filters: { id: cart.id } })
  const after = data[0] as { total?: unknown; shipping_total?: unknown }
  res.json({ method, total: Number(after.total ?? 0), shipping_total: Number(after.shipping_total ?? 0), cod_fee: quote.deliverable ? quote.cod_fee : 0, cod })
}
