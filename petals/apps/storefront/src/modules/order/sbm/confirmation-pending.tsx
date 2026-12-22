"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"

/**
 * Right after paying, the order is grouped by seller a moment later (ADR-007).
 * Ask again every 2 seconds for up to 30 seconds, then say where to find it.
 */
export function ConfirmationPending() {
  const router = useRouter()
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (tries >= 15) return
    const t = setTimeout(() => {
      setTries((n) => n + 1)
      router.refresh()
    }, 2000)
    return () => clearTimeout(t)
  }, [tries, router])
  return (
    <p className="m-0 text-body text-ink-muted" aria-live="polite" data-testid="confirmation-pending">
      {tries < 15
        ? "Your order is placed. We're getting its details ready…"
        : "Your order is placed. Its details will appear under Account → Orders in a few minutes."}
    </p>
  )
}
