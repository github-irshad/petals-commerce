import { Skeleton } from "@modules/ui"

/** Help pages loading (UI state 2): bars in the final layout, never a bare spinner. */
export default function HelpLoading() {
  return (
    <div aria-busy="true" className="mx-auto flex w-full max-w-[1440px] flex-col gap-10 px-4 pb-14 pt-4 sm:px-8 lg:px-12">
      <span className="sr-only">Loading help</span>
      <Skeleton className="h-[220px] w-full" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-[84px] w-full" />
        ))}
      </div>
      <div className="flex max-w-[880px] flex-col gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    </div>
  )
}
