import { clx } from "./clx"

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
})

/** ₹2,490 · ₹1,24,900 (Indian grouping, no .00). */
export function formatInr(amount: number) {
  return inr.format(amount)
}

/** A price. A sale shows the new price in ink and the old one muted and struck through, never red. */
export function Price({
  amount,
  originalAmount,
  className,
}: {
  amount: number
  originalAmount?: number
  className?: string
}) {
  const onSale = originalAmount !== undefined && originalAmount > amount
  return (
    <p className={clx("text-price tabular-nums text-ink", className)}>
      <span>{formatInr(amount)}</span>
      {onSale && (
        <>
          {" "}
          <s className="text-ink-muted">
            <span className="sr-only">was </span>
            {formatInr(originalAmount)}
          </s>
        </>
      )}
    </p>
  )
}
