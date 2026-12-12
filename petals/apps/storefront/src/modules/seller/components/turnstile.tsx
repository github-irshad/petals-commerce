"use client"

import Script from "next/script"
import { useEffect, useRef } from "react"

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  reset: (id?: string) => void
  remove: (id?: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

/**
 * Cloudflare Turnstile bot check for public seller forms (CLAUDE.md). Shown
 * only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set; in local development the
 * backend accepts requests without it. `resetKey` changes after each submit
 * because a token works once.
 */
export function Turnstile({ onToken, resetKey }: { onToken: (token: string) => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)

  const mount = () => {
    if (!SITE_KEY || !box.current || !window.turnstile || widget.current) return
    widget.current = window.turnstile.render(box.current, {
      sitekey: SITE_KEY,
      callback: (t: string) => onToken(t),
      "expired-callback": () => onToken(""),
      theme: "light",
    })
  }

  useEffect(() => {
    mount()
    return () => {
      if (widget.current) window.turnstile?.remove(widget.current)
      widget.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (resetKey && widget.current) {
      window.turnstile?.reset(widget.current)
      onToken("")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey])

  if (!SITE_KEY) return null
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={mount} />
      <div ref={box} />
    </>
  )
}
