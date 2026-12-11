import { clx } from "./clx"
import { ButtonHTMLAttributes, forwardRef } from "react"

export type ButtonVariant = "primary" | "outline" | "inverse" | "link"

const base =
  "inline-flex items-center justify-center gap-2 text-button uppercase transition-colors " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] " +
  "disabled:cursor-not-allowed"

const variants: Record<ButtonVariant, string> = {
  primary:
    "min-h-12 px-8 rounded-none border border-ink bg-ink text-surface-100 hover:bg-black " +
    "focus-visible:outline-ink disabled:border-line disabled:bg-surface-200 disabled:text-ink-muted",
  outline:
    "min-h-12 px-8 rounded-none border border-ink bg-transparent text-ink hover:bg-ink hover:text-surface-100 " +
    "focus-visible:outline-ink disabled:border-line disabled:bg-surface-200 disabled:text-ink-muted",
  inverse:
    "min-h-12 px-8 rounded-none border border-band-ink bg-band-ink text-band hover:bg-white " +
    "focus-visible:outline-band-ink disabled:opacity-60",
  link:
    "min-h-11 border-b border-ink pb-1 text-ink hover:border-cognac focus-visible:outline-ink",
}

/** Classes for a link styled as a button (use with <a> or LocalizedClientLink). */
export function buttonClasses(
  variant: ButtonVariant = "primary",
  { fullWidth = false, className }: { fullWidth?: boolean; className?: string } = {}
) {
  return clx(base, variants[variant], fullWidth && "w-full", className)
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  fullWidth?: boolean
  /** Shows a pending label and disables the button while a request runs. */
  pending?: boolean
  pendingLabel?: string
}

/**
 * The only call-to-action style: square, uppercase, tracked, in ink.
 * One primary per view. Never cognac, rounded, gradient or shadowed.
 */
export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  {
    variant = "primary",
    fullWidth,
    pending = false,
    pendingLabel,
    disabled,
    className,
    children,
    type = "button",
    ...props
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={buttonClasses(variant, { fullWidth, className })}
      {...props}
    >
      {pending ? pendingLabel ?? children : children}
    </button>
  )
})
