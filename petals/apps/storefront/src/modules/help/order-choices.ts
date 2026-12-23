import "server-only"
import { listMyOrders, type OrderCard } from "@lib/data/my-orders"
import { dateIn } from "@modules/account/sbm/order-status"

/** The signed-in shopper's 20 most recent orders, for the help forms' order pickers (#47, #185). */
export async function recentOrders(): Promise<OrderCard[] | "signed_out" | "error"> {
  const page = await listMyOrders("all", 1)
  return typeof page === "string" ? page : page.orders
}

export const orderMeta = (o: OrderCard) => {
  const items = o.packages.flatMap((p) => p.items.map((i) => i.title))
  const names = items.slice(0, 3).join(", ") + (items.length > 3 ? ` and ${items.length - 3} more` : "")
  return [names, dateIn(o.placed_at)].filter(Boolean).join(" · ")
}
