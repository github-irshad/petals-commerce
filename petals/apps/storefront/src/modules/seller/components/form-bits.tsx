"use client"

import { useParams, useRouter } from "next/navigation"
import { ReactNode, SelectHTMLAttributes, useId, useState, useTransition } from "react"
import { Button, FormErrorSummary, Icon, OfflineBanner } from "@modules/ui"
import { clx } from "@modules/ui/components/clx"
import type { ActionResult } from "@lib/seller/types"

/** Labelled select in the same style as Field. */
export function SelectField({
  label,
  error,
  hint,
  options,
  placeholder = "Choose",
  id,
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  error?: string
  hint?: ReactNode
  options: [string, string][]
  placeholder?: string
}) {
  const auto = useId()
  const selectId = id ?? auto
  return (
    <div className={clx("flex flex-col gap-1.5", className)}>
      <label htmlFor={selectId} className="text-label uppercase text-ink-muted">
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${selectId}-error` : hint ? `${selectId}-hint` : undefined}
        className={clx(
          "h-12 w-full min-w-0 rounded-sm border bg-surface-0 px-4 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1",
          error ? "border-error focus-visible:outline-error" : "border-line-strong focus-visible:outline-ink"
        )}
        {...props}
      >
        <option value="">{placeholder}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${selectId}-error`} className="flex items-start gap-1 text-body-s text-error">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : (
        hint && (
          <p id={`${selectId}-hint`} className="text-body-s text-ink-muted">
            {hint}
          </p>
        )
      )}
    </div>
  )
}

/** Pill choices (single or multiple), as in the design's business-type picker. */
export function Chips({
  id,
  legend,
  options,
  value,
  onChange,
  multiple = false,
  error,
}: {
  id: string
  legend: string
  options: [string, string][]
  value: string[]
  onChange: (next: string[]) => void
  multiple?: boolean
  error?: string
}) {
  return (
    <fieldset id={id} tabIndex={-1} className="flex min-w-0 flex-col gap-2.5 outline-none" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-2.5 text-label uppercase text-ink-muted">{legend}</legend>
      <div className="flex flex-wrap gap-2" role={multiple ? "group" : "radiogroup"}>
        {options.map(([v, label]) => {
          const on = value.includes(v)
          return (
            <button
              key={v}
              type="button"
              role={multiple ? "checkbox" : "radio"}
              aria-checked={on}
              onClick={() => onChange(multiple ? (on ? value.filter((x) => x !== v) : [...value, v]) : [v])}
              className={clx(
                "min-h-11 rounded-full border px-4 text-body-s font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                on ? "border-ink bg-ink text-surface-100" : "border-line-strong bg-surface-0 text-ink"
              )}
            >
              {label}
            </button>
          )
        })}
      </div>
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1 text-body-s text-error">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </fieldset>
  )
}

/** One titled block of Settings. */
export function SettingsCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border border-line bg-surface-0 p-4 sm:p-6">
      <h2 className="text-[17px] font-semibold leading-6">{title}</h2>
      {children}
    </section>
  )
}

/** Note box from the design (tinted panel with an icon). */
export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "ok" | "alert" }) {
  return (
    <div role="status" className={clx("flex items-start gap-2.5 p-3.5 text-body-s", tone === "alert" ? "border border-error bg-surface-0" : "bg-surface-200")}>
      <Icon
        name={tone === "ok" ? "check" : tone === "alert" ? "alert" : "clock"}
        size={18}
        className={clx("mt-0.5 shrink-0", tone === "ok" ? "text-success" : tone === "alert" ? "text-error" : "text-ink")}
      />
      <span>{children}</span>
    </div>
  )
}

/**
 * Runs a seller action with field errors, a summary, a pending state and a
 * session-expired redirect. `labels` maps field ids to readable summary text.
 */
export function useSellerForm() {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const run = (action: () => Promise<ActionResult>, onOk: (r: ActionResult) => void) => {
    setMessage(null)
    start(async () => {
      let result: ActionResult
      try {
        result = await action()
      } catch {
        result = { ok: false, message: "We couldn't reach Seller Centre. Check your connection and try again." }
      }
      if (result.sessionExpired) {
        router.push(`/${countryCode}/seller/login?expired=1`)
        return
      }
      setErrors(result.errors ?? {})
      if (!result.ok) {
        setMessage(result.message ?? null)
        return
      }
      onOk(result)
    })
  }
  const go = (path: string) => {
    router.push(`/${countryCode}/seller${path}`)
    router.refresh()
  }
  return { errors, setErrors, message, pending, run, go, countryCode }
}

/** Error summary plus a form-level message, with the offline banner. */
export function FormFeedback({ errors, message }: { errors: Record<string, string>; message: string | null }) {
  return (
    <>
      <OfflineBanner />
      <FormErrorSummary errors={Object.entries(errors).map(([fieldId, m]) => ({ fieldId, message: m }))} />
      {message && <Note tone="alert">{message}</Note>}
    </>
  )
}

/** Back / Save and finish later / Continue, as in the design. */
export function StepActions({
  back,
  pending,
  onSaveLater,
  continueLabel = "Continue",
}: {
  back?: () => void
  pending: boolean
  onSaveLater?: () => void
  continueLabel?: string
}) {
  return (
    <div className="flex flex-wrap justify-between gap-3">
      {back ? (
        <Button variant="outline" onClick={back} disabled={pending}>
          Back
        </Button>
      ) : (
        <span />
      )}
      <div className="flex flex-wrap gap-3">
        {onSaveLater && (
          <button
            type="button"
            onClick={onSaveLater}
            disabled={pending}
            className="min-h-12 px-5 text-body-s font-medium text-ink underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink disabled:text-ink-muted"
          >
            Save and finish later
          </button>
        )}
        <Button type="submit" pending={pending} pendingLabel="Saving…">
          {continueLabel}
        </Button>
      </div>
    </div>
  )
}
