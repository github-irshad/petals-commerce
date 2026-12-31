"use client"

import { useRouter } from "next/navigation"
import { FormEvent, ReactNode, useState } from "react"
import { STATES } from "@lib/seller/rules"
import type { AccountSettings, NotificationSettings, SellerChange } from "@lib/seller/settings"
import { cancelChange, changeBank, changeBusiness, changePassword, changePickup, changePublicDetails, closeAccount, saveChannels } from "@lib/seller/settings-actions"
import { Button, Field } from "@modules/ui"
import { SellerDetailsList } from "@modules/ui/components/seller-details"
import { Chips, FormFeedback, Note, SettingsCard, useSellerForm } from "./form-bits"
import { AddressFields, fromSaved } from "./pickup-form"

/* Seller settings (#131): business, bank, pickup address, notifications, login and closing the account. */

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
const stateName = (code: string | null) => STATES.find(([k]) => k === code)?.[1] ?? code ?? ""

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-body-s sm:grid-cols-[180px_minmax(0,1fr)]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-muted">{label}</dt>
          <dd className="-mt-2 min-w-0 break-words font-medium sm:mt-0">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A form that stays closed until asked for, and refreshes the page once saved. */
function useEditor() {
  const f = useSellerForm()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  return {
    ...f,
    open,
    done,
    edit: () => {
      setDone(null)
      setOpen(true)
    },
    close: () => {
      f.setErrors({})
      setOpen(false)
    },
    saved: (text: string) => {
      setDone(text)
      setOpen(false)
      router.refresh()
    },
  }
}

function Actions({ pending, label, onCancel }: { pending: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      <Button type="submit" pending={pending} pendingLabel="Saving…">
        {label}
      </Button>
      <Button variant="outline" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
    </div>
  )
}

const Saved = ({ text }: { text: string | null }) => (
  <p role="status" className={text ? "text-body-s text-success" : "sr-only"}>
    {text ?? ""}
  </p>
)

/** What is happening with a request our team checks, with a way to take it back. */
function ChangeStatus({ change, waiting, canEdit }: { change?: SellerChange; waiting: ReactNode; canEdit: boolean }) {
  const f = useSellerForm()
  const router = useRouter()
  if (!change || change.status === "cancelled" || change.status === "approved") return null
  if (change.status === "rejected") {
    return (
      <Note tone="alert">
        <strong className="font-semibold">Your last change wasn&apos;t accepted.</strong> {change.decision_note}
      </Note>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {f.message && <Note tone="alert">{f.message}</Note>}
      <Note>
        {waiting} Sent {when(change.requested_at)}.
      </Note>
      {canEdit && (
        <Button variant="link" className="self-start" disabled={f.pending} onClick={() => f.run(() => cancelChange(change.id), () => router.refresh())}>
          {f.pending ? "Cancelling…" : "Cancel this request"}
        </Button>
      )}
    </div>
  )
}

const changeOf = (a: AccountSettings, kind: SellerChange["kind"]) => a.changes.find((c) => c.kind === kind)
const canAsk = (a: AccountSettings, kind: SellerChange["kind"]) => a.can_edit && changeOf(a, kind)?.status !== "pending" && changeOf(a, "close")?.status !== "pending"

export const OwnerOnly = () => <Note>Only the account owner can change these settings.</Note>

export function BusinessSettings({ account }: { account: AccountSettings }) {
  const e = useEditor()
  const b = account.business
  const start = { legal_name: b.legal_name ?? "", display_name: b.display_name, city: b.city ?? "", gstin: "" }
  const [v, setV] = useState(start)
  const set = (k: keyof typeof v) => (ev: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: ev.target.value })
  const change = changeOf(account, "business")
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    e.run(() => changeBusiness(v), () => e.saved("Sent. We'll tell you once it's checked."))
  }
  return (
    <SettingsCard title="Business details">
      <Rows
        rows={[
          ["Legal name", b.legal_name ?? "Not added"],
          ["Name on invoices", b.display_name],
          ["GSTIN", b.gstin_last4 ? `Ends ${b.gstin_last4}` : "Not added"],
          ["PAN", b.pan_last4 ? `Ends ${b.pan_last4}` : "Not added"],
          ["City and state", [b.city, stateName(b.state)].filter(Boolean).join(", ")],
        ]}
      />
      <ChangeStatus
        change={change}
        canEdit={account.can_edit}
        waiting={
          <>
            <strong className="font-semibold">Being checked:</strong> {[change?.details.legal_name, change?.details.display_name, change?.details.city, change?.details.gstin_last4 && `GSTIN ending ${change.details.gstin_last4}`].filter(Boolean).join(" · ")}. Invoices keep your current details until then.
          </>
        }
      />
      <Saved text={e.done} />
      {!account.can_edit && <OwnerOnly />}
      {canAsk(account, "business") && !e.open && (
        <Button variant="outline" className="self-start" onClick={() => { setV(start); e.edit() }}>
          Change details
        </Button>
      )}
      {e.open && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 border-t border-line pt-4">
          <FormFeedback errors={e.errors} message={e.message} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field id="legal_name" label="Legal business name" value={v.legal_name} onChange={set("legal_name")} error={e.errors.legal_name} hint="As on your GST registration." />
            <Field id="display_name" label="Name on invoices" value={v.display_name} onChange={set("display_name")} error={e.errors.display_name} hint={`Shown as "Sold by".`} />
            <Field id="gstin" label="New GSTIN (optional)" autoCapitalize="characters" value={v.gstin} onChange={set("gstin")} error={e.errors.gstin} hint="Leave empty to keep the current one. It must have the same PAN." />
            <Field id="city" label="City" value={v.city} onChange={set("city")} error={e.errors.city} />
          </div>
          <p className="text-body-s text-ink-muted">Our team checks changes against your GST registration before they go on invoices.</p>
          <Actions pending={e.pending} label="Send for checking" onCancel={e.close} />
        </form>
      )}
    </SettingsCard>
  )
}

/** What the law makes public (#281), exactly as shoppers see it, and the parts the seller can change. */
export function PublicDetailsSettings({ account }: { account: AccountSettings }) {
  const e = useEditor()
  const { name, ...d } = account.public_details
  const start = { name: d.contact?.name ?? "", phone: d.contact?.phone ?? "", email: d.contact?.email ?? "", website: d.website ?? "", msme_number: d.msme_number ?? "" }
  const [v, setV] = useState(start)
  const set = (k: keyof typeof v) => (ev: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: ev.target.value })
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    e.run(() => changePublicDetails(v), () => e.saved("Saved. Shoppers see this now."))
  }
  return (
    <SettingsCard title="What shoppers see about you">
      <p className="text-body-s text-ink-muted">
        Consumer law asks every online seller to show these before someone buys. They appear on your product pages and on your customers&apos; orders. Your PAN and bank details are never listed (a GSTIN does contain the PAN). The address is your registered address, or your pickup address if you gave no other.
      </p>
      <SellerDetailsList name={name} details={d} />
      <Saved text={e.done} />
      {!account.can_edit && <OwnerOnly />}
      {account.can_edit && !e.open && (
        <Button variant="outline" className="self-start" onClick={() => { setV(start); e.edit() }}>
          Change contact, website or MSME number
        </Button>
      )}
      {e.open && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 border-t border-line pt-4">
          <FormFeedback errors={e.errors} message={e.message} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field id="public_name" label="Customer care and complaints contact" className="sm:col-span-2" value={v.name} onChange={set("name")} error={e.errors.public_name} />
            <Field id="public_phone" label="Customer care phone" prefix="+91" inputMode="tel" value={v.phone} onChange={set("phone")} error={e.errors.public_phone} />
            <Field id="public_email" label="Customer care email" type="email" value={v.email} onChange={set("email")} error={e.errors.public_email} />
            <Field id="public_website" label="Website (optional)" inputMode="url" value={v.website} onChange={set("website")} error={e.errors.public_website} />
            <Field id="public_msme_number" label="MSME (Udyam) number (optional)" autoCapitalize="characters" value={v.msme_number} onChange={set("msme_number")} error={e.errors.public_msme_number} hint="Like UDYAM-KL-01-0012345." />
          </div>
          <Actions pending={e.pending} label="Save" onCancel={e.close} />
        </form>
      )}
    </SettingsCard>
  )
}

export function BankSettings({ account }: { account: AccountSettings }) {
  const e = useEditor()
  const start = { account_holder: "", account_number: "", confirm_account_number: "", ifsc: "", current_password: "" }
  const [v, setV] = useState(start)
  const set = (k: keyof typeof v) => (ev: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: ev.target.value })
  const change = changeOf(account, "bank")
  const { bank, payouts } = account
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    e.run(() => changeBank(v), () => { setV(start); e.saved("Sent. We've emailed the account owner about this change.") })
  }
  return (
    <SettingsCard title="Payout account">
      <Rows rows={bank ? [["Account holder", bank.account_holder], ["Account", `Ends ${bank.account_last4}`], ["IFSC", bank.ifsc]] : [["Account", "Not added"]]} />
      <ChangeStatus
        change={change}
        canEdit={account.can_edit}
        waiting={
          <>
            <strong className="font-semibold">Being checked:</strong> account ending {change?.details.account_last4} · {change?.details.ifsc}.
          </>
        }
      />
      {payouts.on_hold && (
        <Note>
          <strong className="font-semibold">Payouts are on hold.</strong> {payouts.held_until ? `They can't start again before ${when(payouts.held_until)}` : "They start again"}
          {change?.status === "pending" ? (payouts.held_until ? ", and only once your new account is checked." : " once your new account is checked.") : "."}
        </Note>
      )}
      <Saved text={e.done} />
      {!account.can_edit && <OwnerOnly />}
      {canAsk(account, "bank") && !e.open && (
        <Button variant="outline" className="self-start" onClick={e.edit}>
          {bank ? "Use a different account" : "Add an account"}
        </Button>
      )}
      {e.open && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 border-t border-line pt-4">
          <FormFeedback errors={e.errors} message={e.message} />
          <Note>For your safety, payouts pause for 24 hours when you change this, and until our team has checked the new account.</Note>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field id="account_holder" label="Account holder name" className="sm:col-span-2" value={v.account_holder} onChange={set("account_holder")} error={e.errors.account_holder} hint="Exactly as the bank has it." />
            <Field id="account_number" label="Account number" inputMode="numeric" autoComplete="off" value={v.account_number} onChange={set("account_number")} error={e.errors.account_number} />
            <Field id="confirm_account_number" label="Re-enter account number" inputMode="numeric" autoComplete="off" value={v.confirm_account_number} onChange={set("confirm_account_number")} onPaste={(ev) => ev.preventDefault()} error={e.errors.confirm_account_number} />
            <Field id="ifsc" label="IFSC" autoCapitalize="characters" value={v.ifsc} onChange={set("ifsc")} error={e.errors.ifsc} />
            <Field id="current_password" label="Your password" type="password" autoComplete="current-password" value={v.current_password} onChange={set("current_password")} error={e.errors.current_password} />
          </div>
          <Actions pending={e.pending} label="Change account" onCancel={() => { setV(start); e.close() }} />
        </form>
      )}
    </SettingsCard>
  )
}

export function PickupSettings({ account }: { account: AccountSettings }) {
  const e = useEditor()
  const p = account.pickup_address
  const [v, setV] = useState(fromSaved(p))
  const [password, setPassword] = useState("")
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    e.run(() => changePickup({ ...v, current_password: password }), () => { setPassword(""); e.saved("Saved. Couriers use this address from your next pickup.") })
  }
  return (
    <SettingsCard title="Pickup address">
      <p className="text-body-s">
        {p ? [p.contact_name, p.address_1, p.address_2, p.landmark, p.city, stateName(p.state), p.pincode].filter(Boolean).join(", ") : "No pickup address yet."}
      </p>
      <Saved text={e.done} />
      {account.can_edit && !e.open && (
        <Button variant="outline" className="self-start" onClick={() => { setV(fromSaved(p)); e.edit() }}>
          Change address
        </Button>
      )}
      {e.open && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 border-t border-line pt-4">
          <FormFeedback errors={e.errors} message={e.message} />
          <AddressFields prefix="pickup_" value={v} onChange={setV} errors={e.errors} />
          <Field id="current_password" label="Your password" type="password" autoComplete="current-password" value={password} onChange={(ev) => setPassword(ev.target.value)} error={e.errors.current_password} />
          <Actions pending={e.pending} label="Save address" onCancel={() => { setPassword(""); e.close() }} />
        </form>
      )}
    </SettingsCard>
  )
}

const CHANNELS: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", sms: "SMS" }

export function NotificationSettingsForm({ initial, canEdit }: { initial: NotificationSettings; canEdit: boolean }) {
  const f = useSellerForm()
  const [channels, setChannels] = useState(initial.channels)
  const [done, setDone] = useState(false)
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    setDone(false)
    f.run(() => saveChannels(channels), () => setDone(true))
  }
  return (
    <SettingsCard title="How we reach you">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormFeedback errors={f.errors} message={f.message} />
        <fieldset disabled={!canEdit || f.pending} className="min-w-0">
          <Chips id="channels" legend="Send updates by" multiple options={initial.available.map((c) => [c, CHANNELS[c] ?? c])} value={channels} onChange={(c) => { setChannels(c); setDone(false) }} error={f.errors.channels} />
        </fieldset>
        <p className="text-body-s text-ink-muted">New orders, returns to answer, reviews and payouts. Security notices always go to the owner&apos;s email too.</p>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" pending={f.pending} pendingLabel="Saving…">
              Save changes
            </Button>
            <Saved text={done ? "Saved." : null} />
          </div>
        ) : (
          <OwnerOnly />
        )}
      </form>
    </SettingsCard>
  )
}

export function LoginSettings({ account }: { account: AccountSettings }) {
  const e = useEditor()
  const start = { current_password: "", new_password: "", confirm_password: "" }
  const [v, setV] = useState(start)
  const set = (k: keyof typeof v) => (ev: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: ev.target.value })
  const { login } = account
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    e.run(() => changePassword(v), () => { setV(start); e.saved("Your password is changed. Any other device was signed out.") })
  }
  return (
    <SettingsCard title="Your login">
      <Rows rows={[["Name", login.name ?? "Not added"], ["Email", login.email ?? ""], ["Mobile", login.phone ? `+91 ${login.phone}` : "Not added"], ["Role", login.role === "owner" ? "Owner" : "Staff"]]} />
      <p className="text-body-s text-ink-muted">To change your email or mobile, contact seller support so we can confirm it&apos;s you.</p>
      <Saved text={e.done} />
      {!e.open ? (
        <Button variant="outline" className="self-start" onClick={e.edit}>
          Change password
        </Button>
      ) : (
        <form onSubmit={submit} noValidate className="flex max-w-[420px] flex-col gap-4 border-t border-line pt-4">
          <FormFeedback errors={e.errors} message={e.message} />
          <input type="email" name="username" autoComplete="username" value={login.email ?? ""} readOnly hidden />
          <Field id="current_password" label="Current password" type="password" autoComplete="current-password" value={v.current_password} onChange={set("current_password")} error={e.errors.current_password} />
          <Field id="new_password" label="New password" type="password" autoComplete="new-password" value={v.new_password} onChange={set("new_password")} error={e.errors.new_password} hint="At least 12 characters with letters and numbers." />
          <Field id="confirm_password" label="New password again" type="password" autoComplete="new-password" value={v.confirm_password} onChange={set("confirm_password")} error={e.errors.confirm_password} />
          <Actions pending={e.pending} label="Change password" onCancel={() => { setV(start); e.close() }} />
        </form>
      )}
    </SettingsCard>
  )
}

export function CloseAccount({ account }: { account: AccountSettings }) {
  const e = useEditor()
  const [v, setV] = useState({ reason: "", current_password: "" })
  const change = changeOf(account, "close")
  const blockers = account.closing_blockers
  if (!account.can_edit) return null
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    e.run(() => closeAccount(v), () => { setV({ reason: "", current_password: "" }); e.saved("Sent. Your products are off sale.") })
  }
  return (
    <SettingsCard title="Close your seller account">
      <p className="text-body-s text-ink-muted">Your products come off sale at once. Our team closes the account when every payout is settled. We keep order and invoice records, as the law requires.</p>
      <ChangeStatus change={change} canEdit waiting={<><strong className="font-semibold">Closing.</strong> We&apos;re checking that your payouts are settled. If you cancel, send your products for review again to sell them.</>} />
      <Saved text={e.done} />
      {change?.status !== "pending" &&
        (blockers.length ? (
          <Note>
            <strong className="font-semibold">You can&apos;t close it yet:</strong> {blockers.map((b) => b.text).join(", ")}.
          </Note>
        ) : !e.open ? (
          <Button variant="outline" className="self-start" onClick={e.edit}>
            Close account
          </Button>
        ) : (
          <form onSubmit={submit} noValidate className="flex max-w-[420px] flex-col gap-4 border-t border-line pt-4">
            <FormFeedback errors={e.errors} message={e.message} />
            <Field id="reason" label="Why are you leaving? (optional)" maxLength={500} value={v.reason} onChange={(ev) => setV({ ...v, reason: ev.target.value })} />
            <Field id="current_password" label="Your password" type="password" autoComplete="current-password" value={v.current_password} onChange={(ev) => setV({ ...v, current_password: ev.target.value })} error={e.errors.current_password} />
            <Actions pending={e.pending} label="Close my account" onCancel={e.close} />
          </form>
        ))}
    </SettingsCard>
  )
}
