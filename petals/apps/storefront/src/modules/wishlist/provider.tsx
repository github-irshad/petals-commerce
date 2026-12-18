"use client"

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { usePathname, useParams, useRouter } from "next/navigation"
import { getWishlistIds, toggleWishlist } from "@lib/data/wishlist"

/*
 * Which products the shopper has saved (board #165), loaded once per page
 * load from the server and updated optimistically when a heart is tapped.
 */
type Ctx = { saved: Set<string>; toggle: (productId: string) => Promise<{ ok: boolean; message?: string }> }
const WishlistContext = createContext<Ctx | null>(null)

export function WishlistProvider({ initialIds, children }: { initialIds: string[]; children: ReactNode }) {
  const [saved, setSaved] = useState(() => new Set(initialIds))
  const router = useRouter()
  const path = usePathname()
  const { countryCode } = useParams<{ countryCode: string }>()

  // Product pages are pre-rendered without the shopper, so ask once in the browser too.
  useEffect(() => {
    let live = true
    getWishlistIds()
      .then((ids) => live && setSaved(new Set(ids)))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  const toggle = useCallback(
    async (productId: string) => {
      const save = !saved.has(productId)
      const flip = (on: boolean) =>
        setSaved((s) => {
          const n = new Set(s)
          if (on) n.add(productId)
          else n.delete(productId)
          return n
        })
      flip(save)
      const next = `${path}${typeof window !== "undefined" ? window.location.search : ""}`
      const r = await toggleWishlist(productId, save, next)
      if (r.ok) return { ok: true }
      flip(!save)
      if (r.signIn) {
        router.push(`/${countryCode ?? "in"}/account`)
        return { ok: false }
      }
      return { ok: false, message: r.message }
    },
    [saved, path, router, countryCode]
  )

  return <WishlistContext.Provider value={{ saved, toggle }}>{children}</WishlistContext.Provider>
}

export function useWishlist(): Ctx {
  // Outside the provider (e.g. the dev UI kit) hearts do nothing.
  return useContext(WishlistContext) ?? { saved: new Set(), toggle: async () => ({ ok: false }) }
}
