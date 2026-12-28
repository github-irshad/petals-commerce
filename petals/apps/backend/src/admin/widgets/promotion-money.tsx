import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminPromotion, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Checkbox, Container, Heading, Input, Label, Text, toast } from "@medusajs/ui"
import { FormEvent, useEffect, useState } from "react"
import { inr, readAmount, useCouponMoney, useSaveCouponMoney, whoPaysText } from "../lib/money-rules"

/** Who pays for this coupon, and the smallest bag it works on (board #266). Empty fields follow Money rules. */
const PromotionMoney = ({ data: promotion }: DetailWidgetProps<AdminPromotion>) => {
  const { data, isLoading, isError } = useCouponMoney(promotion.id)
  const save = useSaveCouponMoney(promotion.id)
  const [share, setShare] = useState("")
  const [min, setMin] = useState("")
  const [influencer, setInfluencer] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!data) return
    setShare(data.money.platform_share_percent === null ? "" : String(data.money.platform_share_percent))
    setMin(data.money.min_cart_value === null ? "" : String(data.money.min_cart_value))
    setInfluencer(data.money.influencer)
  }, [data])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const platform_share_percent = share.trim() ? readAmount(share, 100) : null
    const min_cart_value = min.trim() ? readAmount(min, 1_000_000) : null
    if (share.trim() && platform_share_percent === null) return setError("Our share: enter a number from 0 to 100, with at most 2 decimals.")
    if (min.trim() && min_cart_value === null) return setError("Minimum bag: enter an amount from ₹0 to ₹10,00,000, with at most 2 decimals.")
    save.mutate({ platform_share_percent, influencer, min_cart_value }, { onSuccess: () => toast.success("Saved. Orders already placed keep their split."), onError: (err) => setError((err as Error).message) })
  }

  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <Heading level="h2">Who pays for this coupon</Heading>
      {isLoading || isError || !data ? (
        <Text size="small" className="text-ui-fg-subtle">{isError ? "Couldn't load this. Refresh to try again." : "Loading…"}</Text>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-y-3">
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="coupon-share">Our share (%)</Label>
            <Input id="coupon-share" size="small" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />
            <Text size="xsmall" className="text-ui-fg-subtle">
              Empty follows Money rules: {whoPaysText(data.rules.platform_share_percent).toLowerCase()}. We never pay more than {data.rules.max_percent}% of the item value.
            </Text>
          </div>
          <div className="flex items-center gap-x-2">
            <Checkbox id="coupon-influencer" checked={influencer} onCheckedChange={(v) => setInfluencer(v === true)} />
            <Label size="small" htmlFor="coupon-influencer">Influencer code</Label>
          </div>
          <div className="flex flex-col gap-y-1">
            <Label size="small" htmlFor="coupon-min">Minimum bag (₹)</Label>
            <Input id="coupon-min" size="small" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} />
            <Text size="xsmall" className="text-ui-fg-subtle">
              Items before the coupon, without delivery. Empty: {influencer ? inr(data.rules.influencer_min_cart_value) : "no minimum"}.
            </Text>
          </div>
          {error && <Text size="small" role="alert" className="text-ui-fg-error">{error}</Text>}
          <div className="flex justify-end">
            <Button type="submit" size="small" variant="secondary" isLoading={save.isPending}>Save</Button>
          </div>
        </form>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "promotion.details.side.after" })

export default PromotionMoney
