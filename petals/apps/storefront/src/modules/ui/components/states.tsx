import { ReactNode } from "react"
import { StateAction, StatePanel } from "./state-panel"

/*
 * Ready-made states with the copy from the design canvas ("System states").
 * Every screen uses these instead of writing its own. Copy can be overridden.
 */

type Common = { primary?: StateAction | ReactNode; secondary?: StateAction | ReactNode; className?: string; headingLevel?: 1 | 2 }

/** 1. Empty: nothing here yet (bag, wishlist, orders, seller lists). */
export function EmptyState({
  label,
  title,
  children,
  signed,
  ...rest
}: Common & { label: string; title: string; children?: ReactNode; signed?: boolean }) {
  return (
    <StatePanel role="status" label={label} title={title} signed={signed} {...rest}>
      {children}
    </StatePanel>
  )
}

/** 3. Error: something failed. The error itself goes to Sentry, never on screen. */
export function ErrorState({
  title = "Something went wrong on our side.",
  children = "Please try again. Your bag and wishlist are saved.",
  primary = { label: "Try again", href: "" },
  ...rest
}: Common & { title?: string; children?: ReactNode }) {
  return (
    <StatePanel role="alert" icon="alert" label="Error" title={title} primary={primary} {...rest}>
      {children}
    </StatePanel>
  )
}

/** 404 page. */
export function NotFoundState(props: Common) {
  return (
    <StatePanel
      label="404 · Page not found"
      title="This page isn't here."
      primary={{ label: "Back to home", href: "/" }}
      secondary={{ label: "Browse categories", href: "/store" }}
      {...props}
    >
      The link may be old, or the product may have been taken down. Everything Mike picked is still
      a search away.
    </StatePanel>
  )
}

/** 503: the store is down for an update. */
export function ServiceUnavailableState({ supportEmail, ...props }: Common & { supportEmail?: string }) {
  return (
    <StatePanel
      role="alert"
      label="503 · Service unavailable"
      title="We'll be right back."
      primary={{ label: "Try again", href: "" }}
      note={supportEmail ? <>Need help with an order? Email {supportEmail}</> : undefined}
      {...props}
    >
      The store is down for a short update. Your bag and wishlist are saved. Please try again in a
      few minutes.
    </StatePanel>
  )
}

/** 6. No results for a search, with suggestions and a request-a-product path. */
export function NoResultsState({
  query,
  suggestions = [],
  ...rest
}: Common & { query: string; suggestions?: { label: string; href: string }[] }) {
  return (
    <StatePanel
      role="status"
      icon="search"
      label="0 results"
      title={`Nothing for "${query}" yet.`}
      primary={rest.primary ?? { label: "Request a product", href: "/request-a-product" }}
      secondary={rest.secondary}
      className={rest.className}
      headingLevel={rest.headingLevel}
      note={
        suggestions.length ? (
          <span className="flex flex-wrap items-center justify-center gap-2">
            Try:
            {suggestions.map((s) => (
              <a key={s.href} href={s.href} className="border-b border-ink text-ink hover:border-cognac">
                {s.label}
              </a>
            ))}
          </span>
        ) : undefined
      }
    >
      Mike hasn&apos;t found one worth listing so far. Check the spelling, try a broader word, or tell
      us what you&apos;re after and we&apos;ll look.
    </StatePanel>
  )
}

/** 7. Permission denied (403), e.g. a seller page opened by a shopper account. */
export function NoAccessState(props: Common) {
  return (
    <StatePanel
      icon="lock"
      label="403 · No access"
      title="This page isn't available to you."
      primary={{ label: "Switch account", href: "/account" }}
      secondary={{ label: "Back to home", href: "/" }}
      {...props}
    >
      You&apos;re signed in with an account that can&apos;t open it. Sign in with the right account,
      or head back to the store.
    </StatePanel>
  )
}

/** 8. Session expired. */
export function SessionExpiredState({ minutes = 30, ...props }: Common & { minutes?: number }) {
  return (
    <StatePanel
      icon="clock"
      label="Session expired"
      title="You've been signed out."
      primary={{ label: "Sign in again", href: "/account" }}
      secondary={{ label: "Keep browsing", href: "/" }}
      {...props}
    >
      For your security, we sign you out after {minutes} minutes without activity. Sign in again to
      carry on. Your bag and wishlist are saved.
    </StatePanel>
  )
}

/** 10. Success, e.g. order placed. */
export function SuccessState({
  label,
  title,
  children,
  signed,
  ...rest
}: Common & { label: string; title: string; children?: ReactNode; signed?: boolean }) {
  return (
    <StatePanel role="status" icon="check" label={label} title={title} signed={signed} {...rest}>
      {children}
    </StatePanel>
  )
}
