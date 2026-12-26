import { Skeleton } from "@modules/ui"

/** The bag while it loads: package rows and the summary, never a blank screen. */
export default function Loading() {
  return (
    <div className="mx-auto min-h-screen w-full max-w-[1440px] px-4 pb-12 pt-6 sm:px-8 lg:px-12 lg:pt-10" aria-busy="true" aria-label="Loading your bag">
      <Skeleton className="mb-8 h-12 w-56" />
      <div className="flex flex-col gap-8 lg:flex-row lg:gap-12">
        <div className="flex flex-1 flex-col gap-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-5 border-b border-line pb-5">
              <Skeleton className="aspect-[4/5] w-[88px] shrink-0 sm:w-28" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/3" />
              </div>
            </div>
          ))}
        </div>
        <Skeleton className="h-80 w-full lg:w-[380px]" />
      </div>
    </div>
  )
}
