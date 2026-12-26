"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { signOutDevice, type Device } from "@lib/data/account-devices"
import { Button } from "@modules/ui/components/button"

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })

/** Where you're signed in (board #206): each device, and signing one out. */
export default function Devices({ devices }: { devices: Device[] | null }) {
  const router = useRouter()
  const [ending, setEnding] = useState<string>()
  const [message, setMessage] = useState<{ text: string; error: boolean }>()
  const [pending, start] = useTransition()

  const end = (d: Device) =>
    start(async () => {
      setEnding(d.id)
      setMessage(undefined)
      const r = await signOutDevice(d.id)
      setMessage(r.ok ? { text: `${d.device} has been signed out.`, error: false } : { text: r.message, error: true })
      router.refresh()
    })

  return (
    <section className="flex flex-col gap-4" data-testid="devices" aria-labelledby="devices-h">
      <div className="flex flex-col gap-2">
        <h2 id="devices-h" className="text-[18px] font-semibold leading-7">Where you’re signed in</h2>
        <p className="text-base-regular text-ink-muted">Don’t recognise a device? Sign it out here.</p>
      </div>
      {devices === null ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-base-regular">We couldn’t load your devices.</p>
          <Button variant="outline" pending={pending} pendingLabel="Loading…" onClick={() => start(() => router.refresh())}>
            Try again
          </Button>
        </div>
      ) : devices.length === 0 ? (
        <p className="text-base-regular">Your devices show here the next time you sign in.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {devices.map((d) => (
            <li key={d.id} className="flex min-h-16 items-center justify-between gap-4 py-3">
              <div className="flex min-w-0 flex-col">
                <span className="text-[15px] font-medium leading-6">{d.device}</span>
                <span className="text-[14px] leading-5 text-ink-muted">
                  {d.current ? "This device" : `Last used ${when(d.last_seen_at)}`}
                </span>
              </div>
              {!d.current && (
                <Button variant="outline" aria-label={`Sign out ${d.device}, last used ${when(d.last_seen_at)}`} disabled={pending} pending={pending && ending === d.id} pendingLabel="Signing out…" onClick={() => end(d)}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p role={message?.error ? "alert" : "status"} className={message ? `text-[14px] leading-5 ${message.error ? "text-error" : ""}` : "sr-only"}>
        {message?.text}
      </p>
    </section>
  )
}
