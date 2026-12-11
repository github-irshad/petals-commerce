import { clx } from "./clx"

/** The cognac badge on Mike's favourites. At most one in four products in a grid. */
export function MikesPickBadge({ className }: { className?: string }) {
  return (
    <span
      className={clx(
        "inline-flex items-center rounded-sm bg-cognac px-2 py-1 text-[10px] font-semibold uppercase leading-[14px] tracking-[0.16em] text-white",
        className
      )}
    >
      Mike&apos;s pick
    </span>
  )
}
