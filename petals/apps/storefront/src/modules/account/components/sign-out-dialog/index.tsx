"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useParams, useRouter } from "next/navigation"
import { signOutAccount } from "@lib/data/account-session"
import { Button } from "@modules/ui/components/button"

/**
 * Sign out? (board #166, design: Account › signout). Optionally ends every
 * other session of the account too. A native <dialog>: focus is trapped and
 * Escape closes it.
 */
export default function SignOutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { countryCode } = useParams<{ countryCode: string }>()
  const router = useRouter()
  const [everywhere, setEverywhere] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string>()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="so-h"
      className="m-auto w-[min(440px,calc(100vw-32px))] bg-surface-100 p-8 text-ink backdrop:bg-ink/40"
      data-testid="sign-out-dialog"
    >
      <h2 id="so-h" className="font-display text-[28px] font-semibold leading-9">Sign out?</h2>
      <p className="mt-3 text-[15px] leading-6 text-ink-muted">
        Your bag, wishlist and orders stay saved to your account. You’ll need a new code to sign in again.
      </p>
      <label className="mt-5 flex min-h-11 cursor-pointer items-center gap-3 text-[14px] leading-5">
        <input type="checkbox" className="h-5 w-5 accent-ink" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
        Also sign out on my other devices
      </label>
      {error && (
        <p role="alert" className="mt-4 text-[14px] leading-5 text-error">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button pending={pending} pendingLabel="Signing out…" onClick={() =>
            start(async () => {
              setError(undefined)
              const r = await signOutAccount(countryCode, everywhere)
              if (r && !r.ok) {
                setError(r.message)
                if (r.signedOut) setTimeout(() => router.refresh(), 4000)
              }
            })
          }>
          Sign out
        </Button>
        <Button variant="outline" onClick={onClose} disabled={pending}>
          Stay signed in
        </Button>
      </div>
    </dialog>
  )
}
