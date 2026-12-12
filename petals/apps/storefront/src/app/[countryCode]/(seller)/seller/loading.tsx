import { Skeleton } from "@modules/ui"
import { SlowNetworkNotice } from "@modules/ui"
import { SellerShell } from "@modules/seller/components/seller-shell"

export default function SellerLoading() {
  return (
    <SellerShell>
      <div aria-busy="true" className="mx-auto flex max-w-[760px] flex-col gap-6">
        <span className="sr-only">Loading Seller Centre</span>
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-9 w-80 max-w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-64 w-full" />
        <SlowNetworkNotice />
      </div>
    </SellerShell>
  )
}
