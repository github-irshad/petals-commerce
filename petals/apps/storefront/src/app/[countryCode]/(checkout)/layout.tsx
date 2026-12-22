import Image from "next/image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

/** Checkout frame (design canvas "Checkout"): back to bag, the wordmark, "Secure checkout". */
export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface-100 text-ink">
      <header className="border-b border-line bg-surface-100">
        <div className="mx-auto grid max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-2 sm:px-8 sm:py-3 lg:px-12 lg:py-3.5">
          <LocalizedClientLink href="/cart" className="inline-flex min-h-11 items-center gap-1.5 text-button uppercase" data-testid="back-to-cart-link">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
            <span className="sm:hidden">Bag</span>
            <span className="hidden sm:inline">Back to bag</span>
          </LocalizedClientLink>
          <LocalizedClientLink href="/" aria-label="Selected by Mike, home" data-testid="store-link">
            <Image src="/brand/sbm-wordmark-horizontal-ink.svg" alt="" width={168} height={28} priority className="h-6 w-auto sm:h-7" />
          </LocalizedClientLink>
          <p className="m-0 inline-flex items-center justify-self-end gap-1.5 text-button uppercase">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M5 10h14v10H5zM8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            <span className="sm:hidden">Secure</span>
            <span className="hidden sm:inline">Secure checkout</span>
          </p>
        </div>
      </header>
      <div className="flex-1" data-testid="checkout-container">
        {children}
      </div>
      <footer className="border-t border-line bg-surface-200">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-6 sm:px-8 lg:px-12 lg:py-8">
          <Image src="/brand/sbm-wordmark-horizontal-ink.svg" alt="Selected by Mike" width={144} height={24} className="h-6 w-auto" />
          <p className="m-0 text-[12px] leading-[18px] text-ink-muted">© 2026 Selected by Mike, a Petals company</p>
        </div>
      </footer>
    </div>
  )
}
