"use client"

import { useEffect, useRef } from "react"
import { Icon } from "./icon"

export type FormError = { fieldId: string; message: string }

/**
 * "2 things need fixing" at the top of a form, linking to each field.
 * Takes focus when it appears so keyboard and screen-reader users hear it.
 */
export function FormErrorSummary({ errors }: { errors: FormError[] }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (errors.length) {
      ref.current?.focus()
    }
  }, [errors.length])

  if (!errors.length) {
    return null
  }

  const title = errors.length === 1 ? "1 thing needs fixing" : `${errors.length} things need fixing`

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="border border-error bg-surface-0 p-4 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
    >
      <p className="flex items-center gap-2 text-body font-semibold text-error">
        <Icon name="alert" size={20} />
        {title}
      </p>
      <ul className="mt-2 list-none space-y-1 pl-7">
        {errors.map((e) => (
          <li key={e.fieldId}>
            <a href={`#${e.fieldId}`} className="text-body-s text-ink underline underline-offset-2">
              {e.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
