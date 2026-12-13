import { clx } from "./clx"

/** A grey block in the final layout. Respects reduced motion. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={clx("animate-pulse bg-surface-200 motion-reduce:animate-none", className)}
    />
  )
}

/** Product card placeholder: 4:5 photo tile on photo-bg plus text bars. */
export function ProductCardSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <div className="aspect-[4/5] w-full animate-pulse bg-photo-bg motion-reduce:animate-none" />
      <Skeleton className="h-3 w-1/3" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/4" />
    </div>
  )
}

/** A grid of product skeletons: 2 / 3 / 4 columns like the real grid. */
export function ProductGridSkeleton({
  count = 8,
  label = "Loading products",
}: {
  count?: number
  label?: string
}) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4">
        {Array.from({ length: count }, (_, i) => (
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    </div>
  )
}
