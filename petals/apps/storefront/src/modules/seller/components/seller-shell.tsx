import Image from "next/image"
import { ReactNode } from "react"
import { SignOutButton } from "./sign-out-button"

/** Seller Centre frame: dark top bar with the wordmark and a "Seller Centre" tag (design canvas, Seller Centre). */
export function SellerShell({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface-100">
      <header className="bg-band text-band-ink">
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Image src="/brand/sbm-wordmark-horizontal-ivory.svg" alt="Selected by Mike" width={168} height={28} className="h-6 w-auto sm:h-7" priority />
            <span className="whitespace-nowrap border border-band-muted px-2 max-[392px]:w-min max-[392px]:whitespace-normal text-[10px] font-semibold uppercase leading-4 tracking-[0.16em] text-band-muted">
              Seller Centre
            </span>
          </div>
          {signedIn && <SignOutButton />}
        </div>
      </header>
      <div className="flex-1 px-4 py-8 sm:px-8 sm:py-12">{children}</div>
    </div>
  )
}
