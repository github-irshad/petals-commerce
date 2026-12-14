"use client"

import Image from "next/image"
import { useRef, useState } from "react"
import { MikesPickBadge } from "@modules/ui"

/**
 * Product photos (board #148, design canvas "Product"): from 1024 px a
 * thumbnail column and one large 4:5 photo; below that a swipeable row with
 * dots. Loaded with next/dynamic from the page, so it isn't in the first bundle.
 */
export default function Gallery({ images, title, pick }: { images: string[]; title: string; pick: boolean }) {
  const [active, setActive] = useState(0)
  const rail = useRef<HTMLDivElement>(null)
  const photos = images.length ? images : [null]
  const goTo = (i: number) => {
    setActive(i)
    const el = rail.current
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" })
  }
  const photo = (src: string | null, i: number, eager?: boolean) =>
    src ? (
      <Image src={src} alt={`${title}, photo ${i + 1} of ${photos.length}`} fill priority={eager} sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
    ) : (
      <span className="absolute inset-0 flex items-center justify-center text-body-s text-ink-muted">Photo coming soon</span>
    )

  return (
    <section aria-label="Product photos" className="w-full">
      {/* Large screens */}
      <div className="hidden gap-4 lg:flex">
        {photos.length > 1 && (
          <div className="flex w-[72px] shrink-0 flex-col gap-3">
            {photos.map((src, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Show photo ${i + 1}`}
                aria-pressed={i === active}
                onClick={() => setActive(i)}
                className={`relative aspect-[4/5] w-full overflow-hidden bg-photo-bg ${i === active ? "outline outline-2 outline-ink" : ""}`}
              >
                {src && <Image src={src} alt="" fill sizes="72px" className="object-cover" />}
              </button>
            ))}
          </div>
        )}
        <div className="relative aspect-[4/5] flex-1 overflow-hidden bg-photo-bg">
          {photo(photos[active], active, true)}
          {pick && <MikesPickBadge className="absolute left-3 top-3" />}
        </div>
      </div>
      {/* Phones and tablets: swipe */}
      <div className="lg:hidden">
        <div className="relative">
          <div
            ref={rail}
            onScroll={(e) => {
              const el = e.currentTarget
              setActive(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)))
            }}
            className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
          >
            {photos.map((src, i) => (
              <div key={i} className="relative aspect-[4/5] w-full shrink-0 snap-center bg-photo-bg">
                {photo(src, i, i === 0)}
              </div>
            ))}
          </div>
          {pick && <MikesPickBadge className="absolute left-3 top-3" />}
        </div>
        {photos.length > 1 && (
          <div className="flex justify-center gap-1 pt-3">
            {photos.map((_, i) => (
              <button key={i} type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={i === active} onClick={() => goTo(i)} className="flex h-6 w-6 items-center justify-center">
                <span className={`h-2 w-2 rounded-full ${i === active ? "bg-ink" : "bg-line-strong"}`} />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
