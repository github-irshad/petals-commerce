"use client"

import { useLinkStatus } from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState, useSyncExternalStore, useTransition } from "react"

/*
 * The line at the top of the shop while the next page is on its way (EC-338):
 * without it a click looks as if nothing happened. Links and filters report
 * here; the line shows only when the wait is long enough to notice.
 */

const SHOW_AFTER_MS = 150

let waiting = 0
const listeners = new Set<() => void>()
const change = (by: number) => {
  waiting += by
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

function useReport(pending: boolean) {
  useEffect(() => {
    if (!pending) return
    change(1)
    // Also runs when the link leaves the page, so the line can't get stuck.
    return () => change(-1)
  }, [pending])
}

/** Put inside a `<Link>`: reports while that link's page is loading. */
export function LinkLoading() {
  useReport(useLinkStatus().pending)
  return null
}

/** `router.push` and `replace` that show the line until the page is there, for sort, filters and search. */
export function useLoadingRouter() {
  const router = useRouter()
  const [pending, start] = useTransition()
  useReport(pending)
  const push = useCallback((href: string) => start(() => router.push(href, { scroll: false })), [router])
  const replace = useCallback((href: string) => start(() => router.replace(href, { scroll: false })), [router])
  return { push, replace }
}

/** The line itself, once per layout. */
export default function PageLoading() {
  const busy = useSyncExternalStore(subscribe, () => waiting > 0, () => false)
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!busy) return
    const t = setTimeout(() => setShow(true), SHOW_AFTER_MS)
    return () => {
      clearTimeout(t)
      setShow(false)
    }
  }, [busy])
  return (
    <>
      <p role="status" className="sr-only">{show ? "Loading page" : ""}</p>
      {show && (
        <div aria-hidden="true" data-testid="page-loading" className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px] overflow-hidden bg-line">
          <div className="h-full w-2/5 animate-page-loading bg-cognac motion-reduce:w-full motion-reduce:animate-none" />
        </div>
      )}
    </>
  )
}
