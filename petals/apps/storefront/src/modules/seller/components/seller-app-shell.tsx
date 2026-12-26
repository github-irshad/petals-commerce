import Image from "next/image"
import { ReactNode } from "react"
import { SellerSideNav, SellerTabBar } from "./seller-app-nav"
import { SignOutButton } from "./sign-out-button"

/**
 * Signed-in Seller Centre (board #107, design canvas "Seller Centre"):
 * dark top bar with the seller's name and city, side nav from 1024 px,
 * bottom tab bar below that.
 */
export function SellerAppShell({ children, seller }: { children: ReactNode; seller: { name: string; city: string | null } }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface-100">
      <header className="bg-band text-band-ink">
        <div className="flex items-center justify-between gap-3 px-4 py-2 sm:px-6 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <Image src="/brand/sbm-wordmark-horizontal-ivory.svg" alt="Selected by Mike" width={168} height={28} className="h-6 w-auto sm:h-7" priority />
            <span className="whitespace-nowrap border border-band-muted px-2 max-[392px]:w-min max-[392px]:whitespace-normal text-[10px] font-semibold uppercase leading-4 tracking-[0.16em] text-band-muted">
              Seller Centre
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden truncate text-body-s text-band-muted lg:inline">
              {seller.name}
              {seller.city ? ` · ${seller.city}` : ""}
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <div className="flex w-full flex-1">
        <SellerSideNav />
        <main id="main" className="min-w-0 flex-1 px-4 pb-8 pt-5 sm:px-8 sm:pb-12 sm:pt-7 lg:px-10 lg:pb-16 lg:pt-8">
          {children}
        </main>
      </div>
      <SellerTabBar />
    </div>
  )
}
