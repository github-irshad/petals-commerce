"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Button } from "./button"
import { Icon } from "./icon"

function subscribe(callback: () => void) {
  window.addEventListener("online", callback)
  window.addEventListener("offline", callback)
  return () => {
    window.removeEventListener("online", callback)
    window.removeEventListener("offline", callback)
  }
}

/** True while the browser reports no connection. Server render assumes online. */
export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true
  )
}

/**
 * 4. No internet: a fixed bar that appears while offline and reloads the
 * page data when the connection returns. Mount once in the root layout.
 */
export function OfflineBanner({ onReconnect }: { onReconnect?: () => void }) {
  const online = useOnline()
  const wasOffline = useRef(false)

  useEffect(() => {
    if (!online) {
      wasOffline.current = true
    } else if (wasOffline.current) {
      wasOffline.current = false
      onReconnect?.()
    }
  }, [online, onReconnect])

  if (online) {
    return null
  }
  return (
    <div
      role="alert"
      className="fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-2 bg-band px-4 py-3 text-body-s text-band-ink"
    >
      <Icon name="wifi-off" size={20} />
      You&apos;re offline. Check your Wi-Fi or mobile data; we&apos;ll reload when you&apos;re back.
    </div>
  )
}

/**
 * 5. Slow network: shown inside a loading state once it has been on screen
 * for `afterMs`. Put it next to a skeleton in loading.tsx or a Suspense
 * fallback; it unmounts by itself when the content arrives.
 */
export function SlowNetworkNotice({
  afterMs = 5000,
  onRetry,
}: {
  afterMs?: number
  onRetry?: () => void
}) {
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), afterMs)
    return () => window.clearTimeout(timer)
  }, [afterMs])

  if (!slow) {
    return null
  }
  return (
    <div
      role="status"
      className="mx-auto my-6 flex max-w-[560px] flex-col items-center gap-3 border border-line bg-surface-0 p-4 text-center text-body-s text-ink-muted sm:flex-row sm:text-left"
    >
      <Icon name="clock" size={20} className="shrink-0 text-ink" />
      <span className="flex-1">
        This is taking longer than usual. Your connection may be slow; we&apos;re still trying.
      </span>
      <Button
        variant="link"
        onClick={onRetry ?? (() => window.location.reload())}
      >
        Retry
      </Button>
    </div>
  )
}
