import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { addToCartWorkflow, deleteLineItemsWorkflow, deletePaymentSessionsWorkflow } from "@medusajs/medusa/core-flows"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { PAYOUT_MODULE } from "../../modules/payout"
import type PayoutModuleService from "../../modules/payout/service"
import { moneyRulesAt } from "../money-rules"
import { loadSettlements } from "../payouts/load"
import { pg } from "../payouts/run"
import { settleOrder } from "../payouts/settlement"

/*
 * Refused cash on delivery (#271, lifecycles §4.1). The couriers' cost is
 * recorded once against the shopper. When the money rules say so, and said so
 * when that order was placed, it goes on their next bag as its own line, which
 * they see before paying. It is paid online only: on another cash on delivery
 * order it could be refused again. Once paid, the seller gets back the share
 * they bore; we keep ours.
 *
 * The line has no product or seller, so the order split leaves it on the
 * checkout and no package, invoice or payout ever contains it.
 */

type Row = Record<string, any>
type Shipment = { id: string; order_id: string; package_status: string; ndr_reason: string | null }
export type OwedCharge = { id: string; order_number: string; amount: number }

/** Bag line metadata: the charge it collects. Shoppers can't write `sbm_*` keys. */
const LINE_KEY = "sbm_refusal_charge"
export const refusalChargeOf = (line: { metadata?: unknown } | null | undefined): string | null => {
  const id = (line?.metadata as Row | null | undefined)?.[LINE_KEY]
  return typeof id === "string" && id ? id : null
}

const paise = (n: unknown) => Math.round((Number(n) + Number.EPSILON) * 100)
const care = (container: MedusaContainer) => container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

/** Records what a refused package cost. Null when it isn't a refused cash on delivery package, or is recorded already. */
export async function recordRefusal(container: MedusaContainer, s: Shipment) {
  // Only a refusal: not being home, or an unclear reason, is never charged.
  if (s.package_status !== "rto_delivered" || s.ndr_reason !== "refused") return null
  const [existing] = await care(container).listRefusalCharges({ order_id: s.order_id }, { select: ["id"], take: 1 })
  if (existing) return null
  const [c] = await loadSettlements(container, [s.order_id])
  if (!c || !c.cod || c.outcome.kind !== "undelivered" || c.outcome.case !== "refused_cod") return null
  const [group] = await (container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService).listOrderGroups({ id: c.order_group_id }, { select: ["id", "customer_id"], take: 1 })
  if (!group?.customer_id) return null
  const { rules, delivery, self_ship } = c.order
  const amount = paise(delivery.total) + paise(rules.costs.return_courier)
  if (amount <= 0) return null
  const { delivery: gets = 0, delivery_cost = 0, return_courier = 0 } = settleOrder(c.order, c.outcome).amounts
  // Our courier: what we take from the seller. Their own: what they paid, less what we pay towards it.
  const sellerShare = self_ship ? amount - paise(gets) - paise(return_courier) : -paise(delivery_cost) - paise(return_courier)
  try {
    return await care(container).createRefusalCharges({
      order_id: c.order_id,
      order_number: c.number,
      seller_id: c.seller_id,
      customer_id: group.customer_id,
      amount: amount / 100,
      seller_share: Math.min(amount, Math.max(0, sellerShare)) / 100,
      status: rules.refusals.charge_next_order ? "owed" : "not_charged",
    })
  } catch (e) {
    // The unique index: the event and the job got here together.
    const [won] = await care(container).listRefusalCharges({ order_id: s.order_id }, { select: ["id"], take: 1 })
    if (won) return null
    throw e
  }
}

/** What goes on the shopper's next bag. Nothing while the setting is off. */
export async function owedCharges(container: MedusaContainer, customerId: string): Promise<OwedCharge[]> {
  if (!customerId) return []
  const rows = await care(container).listRefusalCharges({ customer_id: customerId, status: "owed" }, { select: ["id", "order_number", "amount"], order: { created_at: "ASC" }, take: 20 })
  if (!rows.length || !(await moneyRulesAt(container)).rules.refusals.charge_next_order) return []
  return rows.map((r) => ({ id: r.id, order_number: r.order_number, amount: Number(r.amount) }))
}

/** One checkout's side of it: the charges it paid, and each package's own while the shopper owes or has paid it. */
export async function refusalsForOrder(container: MedusaContainer, groupId: string, orderIds: string[]) {
  const rows = await care(container).listRefusalCharges({ $or: [{ paid_order_group_id: groupId }, { order_id: orderIds, status: ["owed", "paid", "waived"] }] } as never, { select: ["order_id", "order_number", "amount", "status", "paid_order_group_id"] })
  const collecting = rows.some((r) => r.status === "owed") && (await moneyRulesAt(container)).rules.refusals.charge_next_order
  return {
    paid_here: rows.filter((r) => r.paid_order_group_id === groupId).map((r) => ({ order_number: r.order_number, amount: Number(r.amount) })),
    of: new Map(rows.filter((r) => orderIds.includes(r.order_id) && (r.status !== "owed" || collecting)).map((r) => [r.order_id, { amount: Number(r.amount), status: r.status as "owed" | "paid" | "waived" }])),
  }
}

/** "₹150 for order #SBM-1001, which was refused at the door". */
export const owedText = (owed: OwedCharge[]) =>
  `${inr(owed.reduce((a, c) => a + paise(c.amount), 0) / 100)} for ${[...new Set(owed.map((c) => `order #${c.order_number}`))].join(" and ")}, refused at the door`

/** Makes the bag's charge lines match what the shopper owes now. True when it changed the bag. */
export async function syncRefusalCharges(container: MedusaContainer, cartId: string): Promise<boolean> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "customer_id", "completed_at", "items.id", "items.unit_price", "items.quantity", "items.metadata"],
    filters: { id: cartId },
  })
  const cart = data[0] as Row | undefined
  if (!cart || cart.completed_at) return false
  const items = ((cart.items ?? []) as (Row | null)[]).filter((i): i is Row => !!i)
  const lines = items.filter((i) => refusalChargeOf(i))
  // A bag with nothing else in it is an empty bag.
  const owed = cart.customer_id && items.length > lines.length ? await owedCharges(container, cart.customer_id) : []
  const missing = new Map(owed.map((c) => [c.id, c]))
  const wrong = lines.filter((l) => {
    const c = missing.get(refusalChargeOf(l)!)
    if (!c || Number(l.quantity) !== 1 || paise(l.unit_price) !== paise(c.amount)) return true
    missing.delete(c.id)
    return false
  })
  if (wrong.length) await deleteLineItemsWorkflow(container).run({ input: { cart_id: cart.id, ids: wrong.map((l) => l.id) } })
  if (missing.size) {
    await addToCartWorkflow(container).run({
      input: {
        cart_id: cart.id,
        items: [...missing.values()].map((c) => ({
          title: `Courier cost of refused order #${c.order_number}`,
          quantity: 1,
          unit_price: c.amount,
          is_tax_inclusive: true,
          is_discountable: false,
          requires_shipping: false,
          metadata: { [LINE_KEY]: c.id },
        })) as never,
      },
    })
  }
  return wrong.length > 0 || missing.size > 0
}

/** Ends the payment started on a bag that moves to a shopper who owes a charge: they pay again, and see the new total first. */
export async function stopPaymentIfOwed(container: MedusaContainer, cartId: string, customerId: string) {
  if (!(await owedCharges(container, customerId)).length) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["id", "payment_collection.payment_sessions.id"], filters: { id: cartId } })
  const ids = (((data[0] as Row | undefined)?.payment_collection?.payment_sessions ?? []) as (Row | null)[]).map((p) => p?.id as string | undefined).filter((id): id is string => !!id)
  if (ids.length) await deletePaymentSessionsWorkflow(container).run({ input: { ids } })
}

/** The checkout with these lines is placed and paid. Returns the charges it paid. */
export async function payRefusalCharges(container: MedusaContainer, lines: Row[], groupId: string, customerId: string | null) {
  const paid: string[] = []
  for (const id of lines.map(refusalChargeOf).filter((v): v is string => !!v)) {
    if (await care(container).moveRefusalCharge({ id, status: "owed", customer_id: customerId }, { status: "paid", paid_order_group_id: groupId, paid_at: new Date() })) paid.push(id)
    // Paid or waived between "Pay" and the order: the shopper paid for nothing, so a person must give it back.
    else container.resolve(ContainerRegistrationKeys.LOGGER).error(`Refusal charge ${id} was no longer owed when order group ${groupId} paid it. Refund it to the shopper.`)
  }
  return paid
}

/** The order was undone: they are owed again. */
export async function unpayRefusalCharges(container: MedusaContainer, ids: string[]) {
  for (const id of ids) await care(container).moveRefusalCharge({ id, status: "paid" }, { status: "owed", paid_order_group_id: null, paid_at: null })
}

const MISSED = `
  select s.id, s.order_id, s.package_status, s.ndr_reason
  from package_shipment s
  join order_terms t on t.order_id = s.order_id and t.cod and t.deleted_at is null
  left join refusal_charge r on r.order_id = s.order_id and r.deleted_at is null
  where s.deleted_at is null and s.package_status = 'rto_delivered' and s.ndr_reason = 'refused'
    and r.id is null and s.updated_at > now() - interval '30 days'
  order by s.updated_at desc limit 50`

/** Job: records refusals whose event was missed, and gives sellers back their share of the paid ones. */
export async function settleRefusals(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  let recorded = 0
  let credited = 0
  const { rows } = await pg(container).raw(MISSED)
  for (const s of rows as Shipment[]) {
    try {
      if (await recordRefusal(container, s)) recorded++
    } catch (e) {
      logger.error(`Refusal of ${s.order_id} wasn't recorded: ${(e as Error).message}`)
    }
  }
  const payouts = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  for (const c of await care(container).listRefusalCharges({ status: "paid", seller_credited: false }, { take: 100, order: { paid_at: "ASC" } })) {
    try {
      const key = `refusal:${c.id}`
      const [done] = await payouts.listPayoutLedgerEntries({ idempotency_key: key }, { select: ["id"], take: 1 })
      if (!done && Number(c.seller_share) > 0) {
        await payouts.createPayoutLedgerEntries({ seller_id: c.seller_id, order_id: c.order_id, type: "adjustment", amount: Number(c.seller_share), note: `Order #${c.order_number} was refused at the door; the shopper has now paid the courier cost.`, idempotency_key: key })
        credited++
      }
      await care(container).updateRefusalCharges({ id: c.id, seller_credited: true })
    } catch (e) {
      logger.error(`Refusal charge ${c.id} wasn't credited to its seller: ${(e as Error).message}`)
    }
  }
  return { recorded, credited }
}

/** GET /admin/v1/refusal-charges query. */
export const ListRefusalCharges = z
  .object({
    status: z.enum(["not_charged", "owed", "paid", "waived"]).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type ListRefusalChargesType = z.infer<typeof ListRefusalCharges>

/** POST /admin/v1/refusal-charges/:id/waive body. */
export const WaiveRefusalCharge = z.object({ note: z.string().trim().min(3, "Say why.").max(300) }).strict()
export type WaiveRefusalChargeType = z.infer<typeof WaiveRefusalCharge>

export async function listRefusals(container: MedusaContainer, { status, limit, offset }: ListRefusalChargesType) {
  const [rows, count] = await care(container).listAndCountRefusalCharges(status ? { status } : {}, {
    select: ["id", "order_id", "order_number", "customer_id", "amount", "seller_share", "status", "note", "paid_at", "created_at"],
    order: { created_at: "DESC", id: "DESC" },
    take: limit,
    skip: offset,
  })
  return { charges: rows.map((r) => ({ ...r, amount: Number(r.amount), seller_share: Number(r.seller_share) })), count, limit, offset }
}

export async function waiveRefusal(container: MedusaContainer, id: string, note: string, adminId: string) {
  if (await care(container).moveRefusalCharge({ id, status: "owed" }, { status: "waived", waived_by: adminId, note })) return
  const [row] = await care(container).listRefusalCharges({ id }, { select: ["id"], take: 1 })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Charge not found.")
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a charge that is still owed can be waived.")
}
