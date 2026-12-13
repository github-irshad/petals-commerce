import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Icon, buttonClasses } from "@modules/ui"
import { clx } from "@modules/ui/components/clx"
import { STEPS } from "@lib/seller/rules"
import type { Onboarding } from "@lib/seller/types"

const STEP_PATH: Record<string, string> = {
  business: "business",
  pickup_address: "pickup-address",
  bank: "bank",
  documents: "documents",
  agreement: "agreement",
}

/** Where the seller is: progress while filling in, then the review status page from the design. */
export function ApplicationOverview({
  onboarding,
}: {
  onboarding: Onboarding
}) {
  const o = onboarding
  if (o.status === "draft") return <Progress o={o} />
  if (o.status === "needs_changes") return <NeedsChanges o={o} />
  if (o.status === "approved") {
    return (
      <Status
        icon="check"
        label="Application approved"
        title="You're in. Welcome to Selected by Mike."
      >
        Your seller account is approved. Adding products opens in the next
        update of Seller Centre; we&apos;ll email you as soon as it does.
        {o.agreement.needs_acceptance && (
          <ResignNotice version={o.agreement.current_version} />
        )}
      </Status>
    )
  }
  if (o.status === "submitted" || o.status === "in_review") {
    return (
      <Status
        icon="clock"
        label="Application received"
        title="We're reviewing your application"
      >
        Our team checks your documents and calls you to confirm your details.
        This usually takes a few working days. We&apos;ll email you at each
        step.
        <ReviewSteps reviewing={o.status === "in_review"} />
      </Status>
    )
  }
  return (
    <Status
      icon="alert"
      label="Account on hold"
      title="Your seller account is on hold"
    >
      Please contact seller support and we&apos;ll help you sort it out.
    </Status>
  )
}

function Progress({ o }: { o: Onboarding }) {
  const firstOpen = o.steps.find((s) => s.available && !s.done)
  const allAvailableDone = o.steps
    .filter((s) => s.available)
    .every((s) => s.done)
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-label uppercase text-ink-muted">
          Sell with us · Your application
        </p>
        <h1 className="font-display text-heading">
          {allAvailableDone ? "Almost there" : "Pick up where you left off"}
        </h1>
        <p className="text-body text-ink-muted">
          Your answers are saved as you go. Finish the steps below to send your
          application for review.
        </p>
      </div>
      <ol className="border-t border-ink">
        {o.steps.map((s, i) => {
          const meta = STEPS[i]
          const href = STEP_PATH[s.key]
          return (
            <li
              key={s.key}
              className="flex items-center gap-3.5 border-b border-line py-4"
            >
              <span
                aria-hidden="true"
                className={clx(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-body-s",
                  s.done
                    ? "border-ink bg-ink text-surface-100"
                    : "border-line-strong bg-surface-0 text-ink-muted"
                )}
              >
                {s.done ? <Icon name="check" size={14} /> : i + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-body-s font-semibold">{meta.label}</span>
                <span className="text-body-s text-ink-muted">
                  {s.done
                    ? "Done"
                    : s.available
                    ? "Not finished"
                    : "Opens soon. We'll email you when it does."}
                </span>
              </div>
              {href && s.available && (
                <LocalizedClientLink
                  href={`/seller/onboarding/${href}`}
                  className="min-h-11 content-center text-body-s text-ink underline underline-offset-2"
                >
                  {s.done ? "Edit" : "Start"}
                  <span className="sr-only"> {meta.label}</span>
                </LocalizedClientLink>
              )}
            </li>
          )
        })}
      </ol>
      {firstOpen && STEP_PATH[firstOpen.key] ? (
        <LocalizedClientLink
          href={`/seller/onboarding/${STEP_PATH[firstOpen.key]}`}
          className={buttonClasses("primary", { className: "self-start" })}
        >
          Continue your application
        </LocalizedClientLink>
      ) : null}
    </div>
  )
}

function NeedsChanges({ o }: { o: Onboarding }) {
  const pathFor = (type: string) =>
    ((
      {
        gstin: "business",
        pan: "business",
        bank_account: "bank",
        document: "documents",
        email: "",
        identity_call: "",
      } as Record<string, string>
    )[type] ?? "")
  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-5">
      <Icon name="alert" size={44} className="text-ink" />
      <p className="text-label uppercase text-ink-muted">
        Application · needs changes
      </p>
      <h1 className="font-display text-heading">A few things to fix</h1>
      {o.review_note && (
        <div className="bg-surface-200 p-4 text-body">
          <strong className="font-semibold">From our team:</strong>{" "}
          {o.review_note}
        </div>
      )}
      {o.changes_requested.length > 0 && (
        <ul className="border-t border-ink">
          {o.changes_requested.map((c) => (
            <li
              key={`${c.type}-${c.document_type ?? ""}`}
              className="flex items-start gap-3.5 border-b border-line py-4"
            >
              <Icon
                name="alert"
                size={18}
                className="mt-0.5 shrink-0 text-error"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-body-s font-semibold">{c.label}</span>
                {c.note && (
                  <span className="text-body-s text-ink-muted">{c.note}</span>
                )}
              </div>
              {pathFor(c.type) && (
                <LocalizedClientLink
                  href={`/seller/onboarding/${pathFor(c.type)}`}
                  className="min-h-11 content-center text-body-s text-ink underline underline-offset-2"
                >
                  Fix<span className="sr-only"> {c.label}</span>
                </LocalizedClientLink>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-body-s text-ink-muted">
        Once it&apos;s fixed, send your application again from the agreement
        step. Questions? Reply to our email and we&apos;ll help.
      </p>
    </div>
  )
}

function Status({
  icon,
  label,
  title,
  children,
}: {
  icon: "check" | "clock" | "alert"
  label: string
  title: string
  children: React.ReactNode
}) {
  return (
    <div
      role="status"
      className="mx-auto flex max-w-[640px] flex-col gap-5 pt-6"
    >
      <Icon name={icon} size={44} className="text-ink" />
      <p className="text-label uppercase text-ink-muted">{label}</p>
      <h1 className="font-display text-heading">{title}</h1>
      <div className="flex flex-col gap-5 text-body text-ink-muted">
        {children}
      </div>
    </div>
  )
}

function ReviewSteps({ reviewing }: { reviewing: boolean }) {
  const steps = [
    {
      title: "Application sent",
      text: "We have your details and documents.",
      done: true,
    },
    {
      title: "Documents and details checked",
      text: "Our team checks your GST, PAN, bank account and documents.",
      done: false,
      now: reviewing,
    },
    {
      title: "A call with our team",
      text: "We call you to confirm a few details.",
      done: false,
    },
    { title: "Approved", text: "You can start adding products.", done: false },
  ]
  return (
    <ol className="border-t border-ink text-ink">
      {steps.map((s) => (
        <li
          key={s.title}
          className="flex items-start gap-3.5 border-b border-line py-4"
        >
          <span
            aria-hidden="true"
            className={clx(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
              s.done
                ? "border-ink bg-ink text-surface-100"
                : s.now
                ? "border-ink"
                : "border-line-strong"
            )}
          >
            {s.done && <Icon name="check" size={12} />}
          </span>
          <div className="flex flex-col gap-0.5">
            <span className="text-body-s font-semibold">
              {s.title}
              {s.now && (
                <span className="font-normal text-ink-muted">
                  {" "}
                  · in progress
                </span>
              )}
            </span>
            <span className="text-body-s text-ink-muted">{s.text}</span>
          </div>
        </li>
      ))}
    </ol>
  )
}

function ResignNotice({ version }: { version: string | null }) {
  return (
    <div className="flex flex-col gap-3 border border-ink bg-surface-0 p-4 text-ink">
      <p className="text-body-s">
        <strong className="font-semibold">
          We&apos;ve updated the seller agreement{version ? ` (version ${version})` : ""}.
        </strong>{" "}
        Please read and accept it to keep selling.
      </p>
      <LocalizedClientLink
        href="/seller/onboarding/agreement"
        className={buttonClasses("primary", { className: "self-start" })}
      >
        Read and accept
      </LocalizedClientLink>
    </div>
  )
}
