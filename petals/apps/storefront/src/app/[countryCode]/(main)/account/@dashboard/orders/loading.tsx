import { Skeleton } from "@modules/ui"

/** Your orders while loading (#181): the cards' shape, never a blank screen. */
export default function OrdersLoading() {
  return (
    <div className="flex w-full flex-col gap-6">
      <p role="status" className="sr-only">
        Loading your orders
      </p>
      <div aria-hidden="true" className="flex flex-col gap-6">
        <Skeleton className="h-10 w-56" />
        <div className="flex gap-2">
          <Skeleton className="h-11 w-16" />
          <Skeleton className="h-11 w-28" />
          <Skeleton className="h-11 w-24" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="border border-line">
            <Skeleton className="h-12 w-full" />
            <div className="flex gap-4 px-5 py-4">
              <Skeleton className="aspect-[4/5] w-16" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
