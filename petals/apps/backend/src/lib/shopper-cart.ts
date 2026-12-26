import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { addToCartWorkflow, transferCartCustomerWorkflow } from "@medusajs/medusa/core-flows"
import { awayUntil, NO_DATE_BACK, type Vacation } from "./dispatch"

/*
 * Shopper bags (#79). Bags live on the server; a signed-in shopper has one
 * account bag per store, the same on every device. At sign-in, a guest bag
 * moves into the account bag (or becomes it). Stock is never reserved by a
 * bag: Medusa reserves it only when the order is placed.
 */

const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "UTC" })

/** Refuses items whose seller is on vacation today (#116); their products are hidden, but an open page can still try. */
async function refuseAway(container: MedusaContainer, variantIds: (string | undefined)[]) {
  const ids = [...new Set(variantIds.filter((v): v is string => typeof v === "string"))]
  if (!ids.length) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "product.seller.status", "product.seller.vacation_from", "product.seller.vacation_until"],
    filters: { id: ids },
  })
  for (const v of data as unknown as { product?: { seller?: Vacation | null } | null }[]) {
    const back = awayUntil(v.product?.seller)
    if (back === NO_DATE_BACK) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This seller isn't taking orders right now.")
    if (back) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This seller is away. You can order this again from ${DAY_MONTH.format(new Date(`${back}T00:00:00Z`))}.`)
  }
}

/** At most this many different items in a bag. */
export const MAX_CART_LINES = 30
/** At most this many of one item. */
export const MAX_LINE_QUANTITY = 10

const CartId = z.string().regex(/^cart_[A-Za-z0-9]{1,60}$/, "Unknown bag.")
export const ClaimCart = z.object({ cart_id: CartId.optional() }).strict()

type CartRow = {
  id: string
  customer_id?: string | null
  sales_channel_id?: string | null
  completed_at?: unknown
  updated_at?: string | Date
  customer?: { has_account?: boolean | null } | null
  items?: ({ variant_id?: string | null; quantity: number } | null)[]
}

const CART_FIELDS = ["id", "customer_id", "sales_channel_id", "completed_at", "updated_at", "customer.has_account", "items.variant_id", "items.quantity"]

/**
 * The signed-in shopper's bag for this store, after taking in the guest bag
 * they had before signing in. Returns the bag id to use, or null when they
 * have none yet. A guest bag counts only if it is open, in this store and
 * not someone else's account bag; anything else is ignored.
 */
export async function claimShopperCart(container: MedusaContainer, customerId: string, salesChannelIds: string[], guestCartId?: string): Promise<string | null> {
  const locking = container.resolve(Modules.LOCKING)
  // Two sign-ins at once must not merge the same guest bag twice.
  return locking.execute(`shopper-cart:${customerId}`, () => claim(container, customerId, salesChannelIds, guestCartId), { timeout: 10 })
}

async function claim(container: MedusaContainer, customerId: string, salesChannelIds: string[], guestCartId?: string): Promise<string | null> {
  if (!salesChannelIds.length) return null
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const open = (c: CartRow | undefined): c is CartRow => !!c && !c.completed_at && !!c.sales_channel_id && salesChannelIds.includes(c.sales_channel_id)

  let guest: CartRow | undefined
  if (guestCartId) {
    const { data } = await query.graph({ entity: "cart", fields: CART_FIELDS, filters: { id: guestCartId } })
    const c = data[0] as unknown as CartRow | undefined
    const ownerOk = !c?.customer_id || c.customer_id === customerId || c.customer?.has_account === false
    if (open(c) && ownerOk) guest = c
  }

  const { data: mine } = await query.graph({
    entity: "cart",
    fields: CART_FIELDS,
    filters: { customer_id: customerId, sales_channel_id: salesChannelIds },
    pagination: { take: 20, order: { updated_at: "DESC" } },
  })
  const account = (mine as unknown as CartRow[]).find((c) => open(c) && c.id !== guest?.id)

  if (!guest) return account?.id ?? null
  if (!account) {
    if (guest.customer_id !== customerId) {
      await transferCartCustomerWorkflow(container).run({ input: { id: guest.id, customer_id: customerId } })
    }
    return guest.id
  }

  // Both: the guest items go into the account bag, within the bag limits.
  const have = new Map<string, number>()
  for (const i of account.items ?? []) if (i?.variant_id) have.set(i.variant_id, (have.get(i.variant_id) ?? 0) + Number(i.quantity))
  const add: { variant_id: string; quantity: number }[] = []
  for (const i of guest.items ?? []) {
    if (!i?.variant_id) continue
    const current = have.get(i.variant_id)
    if (current === undefined && have.size >= MAX_CART_LINES) continue
    const quantity = Math.min(Number(i.quantity), MAX_LINE_QUANTITY - (current ?? 0))
    if (quantity <= 0) continue
    have.set(i.variant_id, (current ?? 0) + quantity)
    add.push({ variant_id: i.variant_id, quantity })
  }
  if (add.length) {
    try {
      await addToCartWorkflow(container).run({ input: { cart_id: account.id, items: add } })
    } catch (e) {
      // An item no longer on sale must not cost the shopper their whole bag: add the rest one by one.
      container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Bag merge for ${customerId}: ${(e as Error).message}`)
      for (const item of add) await addToCartWorkflow(container).run({ input: { cart_id: account.id, items: [item] } }).catch(() => undefined)
    }
  }
  return account.id
}

type LineBody = { variant_id?: string; quantity?: number; items?: { variant_id?: string; quantity?: number }[] }

const tooMany = () => new MedusaError(MedusaError.Types.NOT_ALLOWED, `You can have up to ${MAX_LINE_QUANTITY} of one item in your bag.`)
const tooManyLines = () => new MedusaError(MedusaError.Types.NOT_ALLOWED, `Your bag can hold up to ${MAX_CART_LINES} different items. Remove one to add this.`)

/**
 * Bag limits on Medusa's own cart routes (#79): runs after Medusa's
 * validation. POST /store/carts (items), POST /store/carts/:id/line-items
 * and POST /store/carts/:id/line-items/:line_id.
 */
export async function cartLimits(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const body = ((req as { validatedBody?: unknown }).validatedBody ?? req.body ?? {}) as LineBody
    const cartId = req.params?.id
    const lineId = req.params?.line_id

    if (!cartId) {
      // A new bag created with items.
      const sums = new Map<string, number>()
      for (const i of body.items ?? []) if (i?.variant_id) sums.set(i.variant_id, (sums.get(i.variant_id) ?? 0) + Number(i.quantity ?? 1))
      if (sums.size > MAX_CART_LINES) throw tooManyLines()
      if ([...sums.values()].some((q) => q > MAX_LINE_QUANTITY)) throw tooMany()
      await refuseAway(req.scope, [...sums.keys()])
      return next()
    }

    if (Number(body.quantity) > MAX_LINE_QUANTITY) throw tooMany()
    const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["id", "items.id", "items.variant_id", "items.quantity"], filters: { id: cartId } })
    const items = ((data[0] as unknown as { items?: ({ id: string; variant_id?: string | null; quantity: number } | null)[] } | undefined)?.items ?? []).filter((i): i is NonNullable<typeof i> => !!i)

    if (lineId) {
      // Other lines of the same item count too.
      const line = items.find((i) => i.id === lineId)
      const others = line ? items.filter((i) => i.id !== lineId && i.variant_id === line.variant_id).reduce((n, i) => n + Number(i.quantity), 0) : 0
      if (others + Number(body.quantity) > MAX_LINE_QUANTITY) throw tooMany()
      return next()
    }

    const variants = new Set(items.map((i) => i.variant_id))
    const existing = items.filter((i) => i.variant_id === body.variant_id).reduce((n, i) => n + Number(i.quantity), 0)
    if (existing + Number(body.quantity ?? 1) > MAX_LINE_QUANTITY) throw tooMany()
    if (!variants.has(body.variant_id) && variants.size >= MAX_CART_LINES) throw tooManyLines()
    await refuseAway(req.scope, [body.variant_id])
    next()
  } catch (e) {
    next(e)
  }
}
