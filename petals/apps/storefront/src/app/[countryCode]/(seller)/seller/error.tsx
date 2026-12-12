"use client"

import { useEffect } from "react"
import { Button, ErrorState } from "@modules/ui"

/** Unexpected failure in Seller Centre: friendly state, never the raw error. */
export default function SellerError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Sentry picks this up once it is wired (board #43); keep the message out of the page.
    console.error(error.digest ?? "seller-centre-error")
  }, [error])
  return (
    <div className="px-4 py-12">
      <ErrorState primary={<Button onClick={reset}>Try again</Button>}>
        Seller Centre didn&apos;t load. Your application is saved. Try again in a moment.
      </ErrorState>
    </div>
  )
}
