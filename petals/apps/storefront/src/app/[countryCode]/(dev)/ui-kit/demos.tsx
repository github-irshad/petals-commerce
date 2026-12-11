"use client"

import { FormEvent, useState } from "react"
import { Button, Field, FormErrorSummary, OfflineBanner, SlowNetworkNotice } from "@modules/ui"
import type { FormError } from "@modules/ui"

export function FormDemo() {
  const [errors, setErrors] = useState<FormError[]>([])
  const [sent, setSent] = useState(false)

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const mobile = String(data.get("mobile") ?? "").replace(/\D/g, "")
    const pincode = String(data.get("pincode") ?? "").trim()
    const next: FormError[] = []
    if (mobile.length !== 10) {
      next.push({
        fieldId: "demo-mobile",
        message: `Enter a 10-digit mobile number.${mobile ? ` This one has ${mobile.length}.` : ""}`,
      })
    }
    if (!/^\d{6}$/.test(pincode)) {
      next.push({ fieldId: "demo-pincode", message: "Enter a 6-digit pincode." })
    }
    setErrors(next)
    setSent(next.length === 0)
  }

  const errorFor = (id: string) => errors.find((e) => e.fieldId === id)?.message

  return (
    <form noValidate onSubmit={onSubmit} className="flex max-w-[440px] flex-col gap-5">
      <FormErrorSummary errors={errors} />
      <Field id="demo-name" name="name" label="Full name" autoComplete="name" />
      <Field
        id="demo-mobile"
        name="mobile"
        label="Mobile number"
        prefix="+91"
        inputMode="numeric"
        autoComplete="tel-national"
        defaultValue="98765 4321"
        error={errorFor("demo-mobile")}
      />
      <Field
        id="demo-pincode"
        name="pincode"
        label="Pincode"
        inputMode="numeric"
        hint="We check delivery to this pincode."
        error={errorFor("demo-pincode")}
      />
      <Button type="submit" fullWidth>
        Continue to payment
      </Button>
      {sent && <p role="status" className="text-body-s text-success">Looks good.</p>}
    </form>
  )
}

export function NetworkDemo() {
  const [showSlow, setShowSlow] = useState(false)
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-ink-muted">
        Turn off your connection (or use DevTools → Offline) to see the offline bar.
      </p>
      <Button variant="outline" onClick={() => setShowSlow((v) => !v)}>
        {showSlow ? "Hide" : "Show"} slow-network notice
      </Button>
      {showSlow && <SlowNetworkNotice afterMs={0} onRetry={() => setShowSlow(false)} />}
      <OfflineBanner />
    </div>
  )
}
