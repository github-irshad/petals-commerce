import { ReactNode } from "react"
import { clx } from "./clx"
import { Icon, IconName } from "./icon"
import { CapsLabel, Signature } from "./typography"

export type StateAction = { label: string; href: string }

/**
 * The shared layout for every full state (frontend-guidelines §5): caps
 * label, serif title, one line of help, a primary and optional secondary
 * action, an optional note. Never a blank screen or a raw error code.
 */
export function StatePanel({
  label,
  title,
  icon,
  children,
  primary,
  secondary,
  note,
  signed = false,
  role,
  className,
  headingLevel = 1,
}: {
  label: string
  title: string
  icon?: IconName
  children?: ReactNode
  primary?: StateAction | ReactNode
  secondary?: StateAction | ReactNode
  note?: ReactNode
  /** Adds Mike's sign-off (empty bag, first-order states). */
  signed?: boolean
  role?: "status" | "alert"
  className?: string
  /** 2 when the state sits inside a page that already has an h1 (e.g. search results). */
  headingLevel?: 1 | 2
}) {
  const Heading = headingLevel === 2 ? "h2" : "h1"
  return (
    <section
      role={role}
      className={clx(
        "mx-auto flex max-w-[560px] flex-col items-center gap-4 px-4 py-16 text-center sm:py-24",
        className
      )}
    >
      {icon && <Icon name={icon} size={32} className="text-ink" />}
      <CapsLabel>{label}</CapsLabel>
      <Heading className="font-display text-display-l-phone text-ink sm:text-display-l">{title}</Heading>
      {children && <div className="text-body-l text-ink-muted">{children}</div>}
      {signed && <Signature />}
      {(primary || secondary) && (
        <div className="mt-4 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row">
          {renderAction(primary, "primary")}
          {renderAction(secondary, "outline")}
        </div>
      )}
      {note && <p className="mt-2 text-body-s text-ink-muted">{note}</p>}
    </section>
  )
}

function renderAction(action: StateAction | ReactNode | undefined, variant: "primary" | "outline") {
  if (!action) {
    return null
  }
  if (typeof action === "object" && action !== null && "href" in action && "label" in action) {
    const a = action as StateAction
    return (
      <a href={a.href} className={actionClass(variant)}>
        {a.label}
      </a>
    )
  }
  return action as ReactNode
}

function actionClass(variant: "primary" | "outline") {
  // Same look as <Button>; kept here so this file stays a Server Component.
  const base =
    "inline-flex min-h-12 w-full items-center justify-center rounded-none border border-ink px-8 text-button uppercase " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-ink sm:w-auto"
  return variant === "primary"
    ? `${base} bg-ink text-surface-100 hover:bg-black`
    : `${base} bg-transparent text-ink hover:bg-ink hover:text-surface-100`
}
