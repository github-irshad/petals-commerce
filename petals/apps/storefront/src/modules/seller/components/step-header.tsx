import { STEPS } from "@lib/seller/rules"
import { clx } from "@modules/ui/components/clx"

/** "Sell with us · Step N of 5", the title, and the 5-part step bar. */
export function StepHeader({ step, intro }: { step: number; intro?: string }) {
  const current = STEPS[step - 1]
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-label uppercase text-ink-muted">Sell with us · Step {step} of 5</p>
        <h1 className="font-display text-heading">{current.title}</h1>
        <p className="text-body text-ink-muted">
          {intro ?? "Every seller is reviewed before listing. Mike looks at your products; our team checks your documents."}
        </p>
      </div>
      <ol aria-label="Application steps" className="grid grid-cols-5 gap-1.5">
        {STEPS.map((s, i) => (
          <li key={s.key} aria-current={i + 1 === step ? "step" : undefined} className="flex flex-col gap-1.5">
            <span className={clx("h-[3px]", i + 1 <= step ? "bg-ink" : "bg-line")} />
            <span className={clx("text-[11px] leading-4 sm:text-body-s", i + 1 === step ? "font-semibold text-ink" : "text-ink-muted")}>
              {s.label}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function FormCard({ intro, children }: { intro?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5 border border-line bg-surface-0 p-5 sm:p-7">
      {intro && <p className="text-body-s text-ink-muted">{intro}</p>}
      {children}
    </div>
  )
}
