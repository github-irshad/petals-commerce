"use client"

import { FormEvent, ReactNode, useState } from "react"
import type { DispatchSettings, Holiday } from "@lib/seller/dispatch"
import { saveDispatchSettings, type DispatchInput } from "@lib/seller/dispatch-actions"
import { Button, Field, Icon } from "@modules/ui"
import { Chips, FormFeedback, Note, SelectField, useSellerForm } from "./form-bits"

const DAYS: [string, string][] = [["1", "Mon"], ["2", "Tue"], ["3", "Wed"], ["4", "Thu"], ["5", "Fri"], ["6", "Sat"], ["0", "Sun"]]
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const PACKING: [string, string][] = [["0", "Same day"], ["1", "1 working day"], ["2", "2 working days"]]
const CUT_OFF_LABEL: Record<string, string> = { "12:00": "12 pm", "14:00": "2 pm", "16:00": "4 pm" }

const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

/** The next working weekday after `day`, `n` times (holidays aside: this is only the worked example). */
function nextWorking(day: number, n: number, works: number[]) {
  let d = day
  for (let left = n; left > 0; ) {
    d = (d + 1) % 7
    if (works.includes(d)) left--
  }
  return d
}

function example(works: number[], cutOff: string, packing: number | null) {
  if (!works.length || packing === null) return null
  const start = nextWorking(6, 1, works)
  const due = nextWorking(start, packing, works)
  const why = works.includes(0) ? `after your ${CUT_OFF_LABEL[cutOff] ?? cutOff} cut-off` : `after your ${CUT_OFF_LABEL[cutOff] ?? cutOff} cut-off with Sunday off`
  const dispatch = packing === 0 ? `Dispatch it on ${DAY_NAMES[due]}.` : `Dispatch it by ${DAY_NAMES[due]}.`
  return `For example: an order placed at 8 pm on Saturday, ${why}, counts as ${DAY_NAMES[start]}'s. ${dispatch}`
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border border-line bg-surface-0 p-4 sm:p-6">
      <h2 className="text-[17px] font-semibold leading-6">{title}</h2>
      {children}
    </section>
  )
}

export function DispatchSettingsForm({ initial }: { initial: DispatchSettings }) {
  const { errors, setErrors, message, pending, run } = useSellerForm()
  const [form, setForm] = useState<DispatchInput>(() => {
    const { working_days, cut_off, packing_days, holidays, vacation } = initial.dispatch
    return { working_days, cut_off, packing_days, holidays, vacation }
  })
  const [saved, setSaved] = useState(false)
  const [adding, setAdding] = useState<Holiday | null>(null)
  const locked = !initial.can_edit
  const change = (next: Partial<DispatchInput>) => {
    setForm({ ...form, ...next })
    setSaved(false)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSaved(false)
    if (adding && (adding.date || adding.name.trim())) {
      setErrors({ holiday_date: "Add this holiday to the list, or cancel it, before you save." })
      return
    }
    run(
      () => saveDispatchSettings(form),
      () => setSaved(true)
    )
  }

  const addHoliday = () => {
    if (!adding) return
    const name = adding.name.trim()
    const next: Record<string, string> = {}
    if (!adding.date) next.holiday_date = "Choose a date."
    else if (form.holidays.some((h) => h.date === adding.date) || initial.platform_holidays.some((h) => h.date === adding.date)) next.holiday_date = "This date is already a holiday."
    if (!name) next.holiday_name = "Name the holiday."
    else if (/[<>]/.test(name)) next.holiday_name = "Use plain text."
    setErrors(next)
    if (Object.keys(next).length) return
    change({ holidays: [...form.holidays, { date: adding.date, name }].sort((a, b) => a.date.localeCompare(b.date)) })
    setAdding(null)
  }

  const holidays = [...form.holidays.map((h) => ({ ...h, own: true })), ...initial.platform_holidays.map((h) => ({ ...h, own: false }))].sort((a, b) => a.date.localeCompare(b.date))
  const text = example(form.working_days, form.cut_off, form.packing_days)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {locked && <Note>Only the account owner can change these settings.</Note>}
      <FormFeedback errors={errors} message={message} />
      <fieldset disabled={locked || pending} className="flex min-w-0 flex-col gap-5">
        <Card title="When you work">
          <Chips id="working_days" legend="Working days" multiple options={DAYS} value={form.working_days.map(String)} onChange={(v) => change({ working_days: v.map(Number) })} error={errors.working_days} />
          <SelectField
            id="cut_off"
            label="Order cut-off"
            className="max-w-[320px]"
            options={initial.cut_offs.map((c) => [c, CUT_OFF_LABEL[c] ?? c])}
            value={form.cut_off}
            onChange={(e) => e.target.value && change({ cut_off: e.target.value })}
            hint="Orders after this count as the next working day's."
            error={errors.cut_off}
          />
        </Card>

        <Card title="Time to pack">
          <Chips id="packing_days" legend="Dispatch within" options={PACKING} value={form.packing_days === null ? [] : [String(form.packing_days)]} onChange={([v]) => change({ packing_days: Number(v) })} error={errors.packing_days} />
          <p className="text-body-s text-ink-muted" aria-live="polite">
            {text ?? `Until you choose, shoppers are told your orders leave within ${initial.default_days} working days.`} If a product says it needs longer, its own time is used.
          </p>
        </Card>

        <Card title="Holidays">
          <p className="text-body-s text-ink-muted">No dispatch deadlines run on these days.</p>
          {holidays.length > 0 && (
            <ul className="border-t border-line">
              {holidays.map((h) => (
                <li key={`${h.date}-${h.own}`} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2 text-body-s">
                  <span className="min-w-0">
                    <span className="font-medium">{h.name}</span> <span className="text-ink-muted">· {longDate(h.date)}</span>
                  </span>
                  {h.own ? (
                    <button
                      type="button"
                      onClick={() => change({ holidays: form.holidays.filter((x) => x.date !== h.date) })}
                      aria-label={`Remove ${h.name}`}
                      className="min-h-11 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
                    >
                      Remove
                    </button>
                  ) : (
                    <span className="text-ink-muted">Set by Selected by Mike</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {adding ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <Field id="holiday_date" label="Date" type="date" value={adding.date} onChange={(e) => setAdding({ ...adding, date: e.target.value })} error={errors.holiday_date} />
              <Field id="holiday_name" label="Name" maxLength={60} placeholder="e.g. Onam" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} error={errors.holiday_name} className="flex-1" />
              <div className="flex gap-3 sm:pt-[26px]">
                <Button variant="outline" onClick={addHoliday}>
                  Add
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(null)
                    setErrors({})
                  }}
                  className="min-h-12 text-body-s underline underline-offset-2"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setAdding({ date: "", name: "" })} className="min-h-11 self-start text-body-s font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
              + Add a holiday
            </button>
          )}
        </Card>

        <Card title="Vacation mode">
          <div className="flex items-start justify-between gap-4">
            <p id="vacation-text" className="text-body-s text-ink-muted">
              Hide your products while you&apos;re away, instead of collecting orders you can&apos;t ship.
            </p>
            <button
              type="button"
              role="switch"
              aria-checked={!!form.vacation}
              aria-label="Vacation mode"
              aria-describedby="vacation-text"
              onClick={() => change({ vacation: form.vacation ? null : { from: "", until: "" } })}
              className="flex h-11 w-14 shrink-0 items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
            >
              <span className={`flex h-7 w-12 items-center rounded-full border px-0.5 ${form.vacation ? "justify-end border-ink bg-ink" : "border-line-strong bg-surface-200"}`}>
                <span className="h-5 w-5 rounded-full border border-line-strong bg-surface-0" />
              </span>
            </button>
          </div>
          {form.vacation && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="vacation_from" label="From" type="date" value={form.vacation.from} onChange={(e) => change({ vacation: { ...form.vacation!, from: e.target.value } })} error={errors.vacation_from} />
                <Field id="vacation_until" label="Back on" type="date" value={form.vacation.until} onChange={(e) => change({ vacation: { ...form.vacation!, until: e.target.value } })} error={errors.vacation_until} />
              </div>
              <p className="flex items-start gap-2 text-body-s">
                <Icon name="clock" size={18} className="mt-0.5 shrink-0" />
                <span>Orders you already have must still ship on time. Your products come back on their own on the return date.</span>
              </p>
            </>
          )}
        </Card>

        {!locked && (
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" pending={pending} pendingLabel="Saving…">
              Save changes
            </Button>
            <p role="status" className="text-body-s text-success">
              {saved ? "Saved. New orders use these settings." : ""}
            </p>
          </div>
        )}
      </fieldset>
    </form>
  )
}
