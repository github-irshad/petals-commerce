"use client"

import Image from "next/image"
import { useEffect, useRef, useState } from "react"
import { getMiniBag, type MiniBag as Bag } from "@lib/data/mini-bag"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, formatInr } from "@modules/ui"

/** Fired after Add to bag succeeds (#172). */
export const BAG_ADDED = "sbm:bag-added"

/*
 * Mini-cart drawer (#172, frontend-guidelines: surface-0, shadow-overlay,
 * focus trapped, closes on Escape, focus returns). Opens after a successful
 * Add to bag, so the shopper sees what is in the bag without leaving the
 * page. A native modal <dialog> traps focus and restores it on close.
 */
export default function MiniBag() {
  const ref = useRef<HTMLDialogElement>(null)
  const [bag, setBag] = useState<Bag | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const onAdded = () => {
      const dialog = ref.current
      if (!dialog) return
      setFailed(false)
      getMiniBag()
        .then((b) => {
          setBag(b)
          setFailed(!b)
        })
        .catch(() => setFailed(true))
      if (!dialog.open) dialog.showModal()
    }
    window.addEventListener(BAG_ADDED, onAdded)
    return () => window.removeEventListener(BAG_ADDED, onAdded)
  }, [])

  const close = () => ref.current?.close()
  const lines = bag?.lines ?? []

  return (
    <dialog
      ref={ref}
      aria-labelledby="mini-bag-title"
      onClick={(e) => {
        // A click on the backdrop (the dialog itself, outside the panel) closes it.
        if (e.target === ref.current) close()
      }}
      className="fixed inset-y-0 left-auto right-0 m-0 h-full max-h-none w-full max-w-[420px] bg-surface-0 p-0 text-ink shadow-overlay backdrop:bg-ink/30"
      data-testid="mini-bag"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id="mini-bag-title" className="m-0 font-display text-[24px] font-semibold leading-[30px]">
            Added to your bag
          </h2>
          <button type="button" onClick={close} aria-label="Close" className="-mr-2 inline-flex h-11 w-11 items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5" aria-live="polite" aria-busy={!bag && !failed}>
          {failed ? (
            <p className="py-6 text-body text-ink-muted">It&apos;s in your bag. We couldn&apos;t load the list here; open your bag to see it.</p>
          ) : !bag ? (
            <div className="flex flex-col gap-4 py-5" aria-label="Loading your bag">
              {[0, 1].map((i) => (
                <div key={i} className="flex gap-4">
                  <div className="aspect-[4/5] w-16 animate-pulse bg-surface-200 motion-reduce:animate-none" />
                  <div className="flex flex-1 flex-col gap-2 pt-1">
                    <div className="h-4 w-2/3 animate-pulse bg-surface-200 motion-reduce:animate-none" />
                    <div className="h-3 w-1/3 animate-pulse bg-surface-200 motion-reduce:animate-none" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <ul className="m-0 list-none p-0">
              {lines.map((l) => (
                <li key={l.id} className="flex gap-4 border-b border-line py-4" data-testid="mini-bag-line">
                  <div className="relative aspect-[4/5] w-16 shrink-0 overflow-hidden bg-photo-bg">
                    {l.thumbnail && <Image src={l.thumbnail} alt="" fill sizes="64px" className="object-cover" />}
                  </div>
                  <div className="flex min-w-0 flex-1 justify-between gap-3">
                    <div className="min-w-0">
                      <p className="m-0 truncate text-[14px] font-medium leading-5">{l.title}</p>
                      <p className="m-0 text-body-s text-ink-muted">{[l.variant, `Qty ${l.quantity}`].filter(Boolean).join(" · ")}</p>
                    </div>
                    <p className="m-0 whitespace-nowrap text-[14px] font-medium leading-5 tabular-nums">{formatInr(l.amount)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-line px-5 pb-6 pt-4">
          {bag && (
            <div className="flex justify-between text-[14px] leading-5">
              <span>Items ({bag.units})</span>
              <span className="font-medium tabular-nums">{formatInr(bag.itemsAmount)}</span>
            </div>
          )}
          <p className="m-0 text-[12px] leading-[18px] text-ink-muted">Includes GST. Delivery is added per seller package in your bag.</p>
          <LocalizedClientLink href="/cart" onClick={close} className={buttonClasses("primary", { fullWidth: true })} data-testid="mini-bag-view">
            View bag and check out
          </LocalizedClientLink>
          <button type="button" onClick={close} className={buttonClasses("outline", { fullWidth: true })}>
            Continue shopping
          </button>
        </div>
      </div>
    </dialog>
  )
}
