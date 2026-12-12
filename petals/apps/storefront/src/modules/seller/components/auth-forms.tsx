"use client"

import { FormEvent, useState } from "react"
import { Button, Field } from "@modules/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { signInSeller, signUpSeller } from "@lib/seller/actions"
import { EMAIL, MOBILE, normaliseMobile, passwordProblem } from "@lib/seller/rules"
import { FormFeedback, useSellerForm } from "./form-bits"
import { Turnstile } from "./turnstile"

export function SignUpForm() {
  const f = useSellerForm()
  const [v, setV] = useState({ name: "", phone: "", display_name: "", email: "", password: "" })
  const [human, setHuman] = useState("")
  const [reset, setReset] = useState(0)
  // Typing clears that field's message; leaving a field only adds one. So the
  // layout never shifts between pressing and releasing the submit button.
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setV({ ...v, [k]: e.target.value })
    if (f.errors[k]) f.setErrors(({ [k]: _gone, ...rest }) => rest)
  }

  const check = (k: keyof typeof v): string | undefined => {
    if (k === "name" && !v.name.trim()) return "Enter your name."
    if (k === "display_name" && !v.display_name.trim()) return "Enter your shop or brand name."
    if (k === "email" && !EMAIL.test(v.email.trim())) return "Enter an email address like name@business.in."
    if (k === "phone" && !MOBILE.test(normaliseMobile(v.phone))) return "Enter a 10-digit mobile number."
    if (k === "password") return passwordProblem(v.password, v.email.trim().toLowerCase()) ?? undefined
  }
  const blur = (k: keyof typeof v) => () => {
    const e = check(k)
    if (e && v[k]) f.setErrors((prev) => ({ ...prev, [k]: e }))
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const errs = Object.fromEntries(
      (Object.keys(v) as (keyof typeof v)[]).map((k) => [k, check(k)]).filter(([, m]) => m)
    ) as Record<string, string>
    f.setErrors(errs)
    if (Object.keys(errs).length) return
    f.run(
      async () => {
        const r = await signUpSeller({ ...v, turnstile: human })
        setReset((n) => n + 1)
        return r
      },
      () => f.go("/onboarding/verify-email")
    )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FormFeedback errors={f.errors} message={f.message} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <Field id="name" label="Your name" autoComplete="name" value={v.name} onChange={set("name")} onBlur={blur("name")} error={f.errors.name} />
        <Field id="phone" label="Mobile (WhatsApp)" prefix="+91" inputMode="tel" autoComplete="tel-national" value={v.phone} onChange={set("phone")} onBlur={blur("phone")} error={f.errors.phone} hint="New order alerts come here." />
        <Field id="display_name" label="Shop or brand name" className="sm:col-span-2" value={v.display_name} onChange={set("display_name")} onBlur={blur("display_name")} error={f.errors.display_name} hint="You can change it later." />
        <Field id="email" label="Email" type="email" autoComplete="email" className="sm:col-span-2" value={v.email} onChange={set("email")} onBlur={blur("email")} error={f.errors.email} />
        <Field id="password" label="Password" type="password" autoComplete="new-password" className="sm:col-span-2" value={v.password} onChange={set("password")} onBlur={blur("password")} error={f.errors.password} hint="At least 12 characters, with letters and a number." />
      </div>
      <Turnstile onToken={setHuman} resetKey={reset} />
      <Button type="submit" fullWidth pending={f.pending} pendingLabel="Creating your account…">
        Create seller account
      </Button>
      <p className="text-body-s text-ink-muted">
        Already applied?{" "}
        <LocalizedClientLink href="/seller/login" className="text-ink underline underline-offset-2">
          Sign in
        </LocalizedClientLink>
      </p>
    </form>
  )
}

export function SignInForm() {
  const f = useSellerForm()
  const [v, setV] = useState({ email: "", password: "" })
  const [human, setHuman] = useState("")
  const [reset, setReset] = useState(0)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const errs: Record<string, string> = {}
    if (!EMAIL.test(v.email.trim())) errs.email = "Enter the email you signed up with."
    if (!v.password) errs.password = "Enter your password."
    f.setErrors(errs)
    if (Object.keys(errs).length) return
    f.run(
      async () => {
        const r = await signInSeller({ ...v, turnstile: human })
        setReset((n) => n + 1)
        return r
      },
      () => f.go("/onboarding")
    )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FormFeedback errors={f.errors} message={f.message} />
      <Field id="email" label="Email" type="email" autoComplete="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} error={f.errors.email} />
      <Field id="password" label="Password" type="password" autoComplete="current-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} error={f.errors.password} />
      <Turnstile onToken={setHuman} resetKey={reset} />
      <Button type="submit" fullWidth pending={f.pending} pendingLabel="Signing in…">
        Sign in
      </Button>
      <p className="text-body-s text-ink-muted">
        New to Selected by Mike?{" "}
        <LocalizedClientLink href="/seller/join" className="text-ink underline underline-offset-2">
          Apply to sell
        </LocalizedClientLink>
      </p>
    </form>
  )
}
