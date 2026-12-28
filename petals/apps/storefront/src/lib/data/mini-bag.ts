"use server"

import { bagItems } from "@lib/util/bag-items"
import { retrieveCart } from "./cart"

export type MiniBagLine = { id: string; title: string; variant: string; quantity: number; amount: number; thumbnail: string | null; handle: string | null }
export type MiniBag = { lines: MiniBagLine[]; units: number; itemsAmount: number }

/** The visitor's bag for the mini-cart drawer (#172): only what it shows. */
export async function getMiniBag(): Promise<MiniBag | null> {
  const cart = await retrieveCart(undefined, "id,*items,*items.variant,*items.variant.options").catch(() => null)
  if (!cart) return null
  const lines = bagItems(cart)
    .sort((a, b) => ((a.created_at ?? "") > (b.created_at ?? "") ? -1 : 1))
    .map((i) => {
      const values = (i.variant?.options ?? []).map((o) => o?.value).filter(Boolean)
      const quantity = Number(i.quantity)
      return {
        id: i.id,
        title: i.product_title ?? i.title ?? "Item",
        variant: values.length ? values.join(" · ") : i.variant_title ?? "",
        quantity,
        amount: Number(i.unit_price ?? 0) * quantity,
        thumbnail: i.thumbnail ?? null,
        handle: i.product_handle ?? null,
      }
    })
  return {
    lines,
    units: lines.reduce((n, l) => n + l.quantity, 0),
    itemsAmount: lines.reduce((n, l) => n + l.amount, 0),
  }
}
