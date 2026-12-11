"use client"

import { clx } from "./clx"
import { Icon } from "./icon"
import { forwardRef, InputHTMLAttributes, ReactNode, useId } from "react"

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  hint?: ReactNode
  /** Inline validation message. Shown with an icon, never by colour alone. */
  error?: string
  /** Text before the input, e.g. +91 */
  prefix?: string
}

/** Labelled input: 48px, white fill, strong border, 2px radius, caps label above. */
export const Field = forwardRef<HTMLInputElement, Props>(function Field(
  { label, hint, error, prefix, id, className, ...props },
  ref
) {
  const autoId = useId()
  const inputId = id ?? autoId
  const hintId = hint ? `${inputId}-hint` : undefined
  const errorId = error ? `${inputId}-error` : undefined

  return (
    <div className={clx("flex flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="text-label uppercase text-ink-muted">
        {label}
      </label>
      <div
        className={clx(
          "flex h-12 items-center rounded-sm border bg-surface-0 focus-within:outline focus-within:outline-2 focus-within:outline-offset-1",
          error ? "border-error focus-within:outline-error" : "border-line-strong focus-within:border-ink focus-within:outline-ink"
        )}
      >
        {prefix && <span className="pl-4 text-body text-ink-muted">{prefix}</span>}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={[errorId, hintId].filter(Boolean).join(" ") || undefined}
          className="h-full w-full bg-transparent px-4 text-body text-ink outline-none placeholder:text-ink-muted"
          {...props}
        />
      </div>
      {error && (
        <p id={errorId} className="flex items-start gap-1 text-body-s text-error">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="text-body-s text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  )
})
