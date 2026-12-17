import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { WISHLIST_MODULE } from "../modules/wishlist"
import type WishlistModuleService from "../modules/wishlist/service"
import { listStoreProducts, StoreListingQuery } from "./store-listing"

/*
 * Wishlist (board #86): products a signed-in shopper saved, kept on their
 * account so they're there on every device and after signing out. Own
 * items only; at most MAX_WISHLIST. Shown with the same product cards as
 * the listing, so only products still on sale in this store appear.
 */
export const MAX_WISHLIST = 200

const productId = z.string().regex(/^prod_[A-Za-z0-9]{1,60}$/, "Unknown product.")
export const AddToWishlist = z.object({ product_id: productId }).strict()
export const WishlistQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(48).default(24),
    offset: z.coerce.number().int().min(0).max(MAX_WISHLIST).default(0),
  })
  .strict()

const svc = (c: MedusaContainer) => c.resolve(WISHLIST_MODULE) as WishlistModuleService

/** Saved product ids, newest first. */
export async function wishlistIds(container: MedusaContainer, customerId: string): Promise<string[]> {
  const items = await svc(container).listWishlistItems({ customer_id: customerId }, { select: ["product_id"], order: { created_at: "DESC" }, take: MAX_WISHLIST })
  return items.map((i) => i.product_id)
}

/** The wishlist as product cards, newest first; products no longer on sale here are left out. */
export async function listWishlist(container: MedusaContainer, customerId: string, channelIds: string[], q: z.infer<typeof WishlistQuery>) {
  const ids = await wishlistIds(container, customerId)
  const all = await listStoreProducts(container, channelIds, StoreListingQuery.parse({ limit: 48 }), ids)
  // listStoreProducts pages at 48; a wishlist can hold up to 200, so fetch the rest too.
  let cards = all.products
  for (let offset = 48; offset < all.count; offset += 48) {
    cards = cards.concat((await listStoreProducts(container, channelIds, StoreListingQuery.parse({ limit: 48, offset }), ids)).products)
  }
  const byId = new Map(cards.map((c) => [c.id, c]))
  const ordered = ids.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c)
  return { products: ordered.slice(q.offset, q.offset + q.limit), count: ordered.length, limit: q.limit, offset: q.offset }
}

export async function addToWishlist(container: MedusaContainer, customerId: string, channelIds: string[], productId: string) {
  const visible = await listStoreProducts(container, channelIds, StoreListingQuery.parse({ limit: 1 }), [productId])
  if (!visible.count) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This product isn't available.")
  const [existing] = await svc(container).listWishlistItems({ customer_id: customerId, product_id: productId }, { select: ["id"], take: 1 })
  if (existing) return
  const [, count] = await svc(container).listAndCountWishlistItems({ customer_id: customerId }, { select: ["id"], take: 1 })
  if (count >= MAX_WISHLIST) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Your wishlist can hold up to ${MAX_WISHLIST} products. Remove one to save another.`)
  }
  try {
    await svc(container).createWishlistItems({ customer_id: customerId, product_id: productId })
  } catch (e) {
    // Saved at the same moment by another request (unique index): already there.
    const [again] = await svc(container).listWishlistItems({ customer_id: customerId, product_id: productId }, { select: ["id"], take: 1 })
    if (!again) throw e
  }
}

export async function removeFromWishlist(container: MedusaContainer, customerId: string, productId: string) {
  const items = await svc(container).listWishlistItems({ customer_id: customerId, product_id: productId }, { select: ["id"] })
  if (items.length) await svc(container).deleteWishlistItems(items.map((i) => i.id))
}

/** Every item of a shopper's wishlist, for erasing the account (#39). */
export async function clearWishlist(container: MedusaContainer, customerId: string) {
  const items = await svc(container).listWishlistItems({ customer_id: customerId }, { select: ["id"] })
  if (items.length) await svc(container).deleteWishlistItems(items.map((i) => i.id))
}
