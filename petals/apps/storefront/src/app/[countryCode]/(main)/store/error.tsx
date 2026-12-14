"use client"

import { ErrorState } from "@modules/ui"

/** Products couldn't be loaded: a friendly state with a retry, never a raw error (UI state 3). */
export default function CategoryError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-8">
      <ErrorState
        title="We couldn't load these products."
        primary={
          <button type="button" onClick={reset} className="inline-flex min-h-12 items-center bg-ink px-8 text-button uppercase text-surface-100">
            Try again
          </button>
        }
      >
        Please try again in a moment.
      </ErrorState>
    </div>
  )
}
