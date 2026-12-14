import { ProductGridSkeleton, Skeleton } from "@modules/ui"

/** Category page while it loads: the real layout in grey (UI state 2). */
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-5 sm:px-8 lg:px-12">
      <Skeleton className="mb-4 h-3 w-40" />
      <Skeleton className="mb-3 h-3 w-32" />
      <Skeleton className="mb-8 h-10 w-64" />
      <ProductGridSkeleton count={8} label="Loading products" />
    </div>
  )
}
