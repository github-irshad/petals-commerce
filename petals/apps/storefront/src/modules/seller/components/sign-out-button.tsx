"use client"

import { useParams, useRouter } from "next/navigation"
import { useTransition } from "react"
import { signOutSeller } from "@lib/seller/actions"

export function SignOutButton() {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await signOutSeller()
          router.push(`/${countryCode}/seller/login`)
          router.refresh()
        })
      }
      className="min-h-11 shrink-0 whitespace-nowrap px-2 text-body-s text-band-ink underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-band-ink"
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  )
}
