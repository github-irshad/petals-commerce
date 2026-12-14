"use server"

import { retrieveCart } from "./cart"

/** Items in the visitor's bag, for the header icon (works on cached pages too). */
export async function getBagCount(): Promise<number> {
  const cart = await retrieveCart().catch(() => null)
  return (cart?.items ?? []).reduce((n, i) => n + (i.quantity ?? 0), 0)
}
