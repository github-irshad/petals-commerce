import { Alert, Button, Container, Heading, Input, Label, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { FormEvent, useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { legalGaps } from "../../../../../lib/brand-legal"
import { HOME_FIELDS, toForm, toUpdate, useBrandConfig, useUpdateBrandConfig, validate, type BrandForm } from "../../../../lib/brand-configs"

/** Settings → Brands → one brand: edit its settings (board #194). */
const BrandEditPage = () => {
  const { id = "" } = useParams()
  const { data, isLoading, isError, error } = useBrandConfig(id)
  const save = useUpdateBrandConfig(id)
  const [form, setForm] = useState<BrandForm | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (data?.brand_config) setForm(toForm(data.brand_config))
  }, [data])

  if (isLoading || (!form && !isError)) return <Container><Text className="text-ui-fg-subtle">Loading brand…</Text></Container>
  if (isError || !form || !data) return <Container><Text className="text-ui-fg-error">{(error as Error)?.message ?? "Couldn't load this brand."}</Text></Container>

  const set = (k: keyof BrandForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm({ ...form, [k]: e.target.value })
    if (errors[k]) setErrors(({ [k]: _x, ...rest }) => rest)
  }
  const blur = (k: keyof BrandForm) => () => {
    const msg = validate(form)[k]
    if (msg) setErrors((p) => ({ ...p, [k]: msg }))
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const errs = validate(form)
    setErrors(errs)
    if (Object.keys(errs).length) {
      toast.error(`${Object.keys(errs).length === 1 ? "1 thing needs" : `${Object.keys(errs).length} things need`} fixing.`)
      document.getElementById(Object.keys(errs)[0])?.focus()
      return
    }
    save.mutate(toUpdate(form), {
      onSuccess: () => toast.success("Brand settings saved."),
      onError: (err) => toast.error((err as Error).message),
    })
  }

  const field = (k: keyof BrandForm, label: string, hint?: string, props: Record<string, unknown> = {}) => (
    <div className="flex flex-col gap-y-1">
      <Label htmlFor={k} size="small" weight="plus">
        {label}
      </Label>
      <Input
        id={k}
        value={form[k] as string}
        onChange={set(k)}
        onBlur={blur(k)}
        aria-invalid={!!errors[k]}
        aria-describedby={errors[k] ? `${k}-error` : undefined}
        {...props}
      />
      {errors[k] ? (
        <Text id={`${k}-error`} size="small" className="text-ui-fg-error">
          {errors[k]}
        </Text>
      ) : (
        hint && <Text size="small" className="text-ui-fg-subtle">{hint}</Text>
      )}
    </div>
  )

  const area = (k: "head_office_address" | "branch_addresses" | "officer_address", label: string, hint?: string) => (
    <div className="flex flex-col gap-y-1">
      <Label htmlFor={k} size="small" weight="plus">
        {label}
      </Label>
      <Textarea id={k} value={form[k]} onChange={set(k)} onBlur={blur(k)} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `${k}-error` : undefined} />
      {errors[k] ? (
        <Text id={`${k}-error`} size="small" className="text-ui-fg-error">
          {errors[k]}
        </Text>
      ) : (
        hint && <Text size="small" className="text-ui-fg-subtle">{hint}</Text>
      )}
    </div>
  )

  const b = data.brand_config
  const gaps = legalGaps(b)
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-y-3">
      <Container className="flex flex-col gap-y-1 px-6 py-4">
        <Link to="/settings/brands" className="text-ui-fg-subtle text-small">
          ← Brands
        </Link>
        <Heading level="h1">{b.name}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Handle {b.handle} · sales channel {b.sales_channel?.name ?? "—"} · theme {b.theme_key}
        </Text>
      </Container>

      {gaps.length > 0 && (
        <Alert variant="warning" data-testid="legal-gaps">
          <p className="font-medium">Shoppers must be able to see these details by law. Fill them in before launch.</p>
          <ul className="mt-1 list-disc pl-4">
            {gaps.map((g) => (
              <li key={g.label}>
                {g.label}: {g.problem === "missing" ? "not entered" : "still a placeholder"}
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Brand</Heading>
        {field("name", "Brand name")}
        {field("domain", "Domain", "Without https://, e.g. selectedbymike.in. Leave empty until the site is live.")}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <div>
          <Heading level="h2">Legal details</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Required by the Consumer Protection (E-Commerce) Rules. Shown in the shop&apos;s footer and on the contact and grievance pages. An empty one is left out there.
          </Text>
        </div>
        {field("legal_name", "Legal name", "The registered name of the business that runs the shop.")}
        {area("head_office_address", "Head office address")}
        {area("branch_addresses", "Branch addresses", "One address per line. Leave empty if there are no branches.")}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Returns and payment</Heading>
        {field(
          "return_window_days",
          "Return window (days)",
          "Counted from delivery. Shown on each product as 'Returnable within N days'. 0 means no returns. A product can be stricter.",
          { inputMode: "numeric" }
        )}
        <div className="flex items-start gap-x-3">
          <Switch id="cod_enabled" checked={form.cod_enabled} onCheckedChange={(v) => setForm({ ...form, cod_enabled: v })} />
          <div className="flex flex-col">
            <Label htmlFor="cod_enabled" size="small" weight="plus">
              Cash on delivery
            </Label>
            <Text size="small" className="text-ui-fg-subtle">
              Offered only when every item allows it and the order is within the limit. Turn it off for one product or category with metadata cod_allowed = false, for one shopper with customer metadata cod_blocked = true, or for a seller on any of their products.
            </Text>
          </div>
        </div>
        {field("cod_fee", "Cash on delivery fee (₹)", "Added to the delivery charge when the shopper picks cash on delivery, GST included. Shared across the order's sellers.", { inputMode: "decimal" })}
        {field("cod_max_order_total", "Cash on delivery limit (₹)", "Largest order total, fee included, that can be paid with cash on delivery.", { inputMode: "numeric" })}
        {field("cod_max_open_orders", "Cash on delivery orders at a time", "How many unfinished ones a shopper can have. One is finished once it is delivered and its return period is over. 0: no limit.", { inputMode: "numeric" })}
      </Container>

      <Container className="flex items-center justify-between gap-x-4 px-6 py-4">
        <div>
          <Heading level="h2">Delivery charges</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Charges by zone and weight, transit days and PIN codes we don&apos;t deliver to.
          </Text>
        </div>
        <Link to={`/settings/brands/${b.id}/delivery`} className="text-ui-fg-interactive text-small whitespace-nowrap">
          Edit delivery charges →
        </Link>
      </Container>

      <Container className="flex items-center justify-between gap-x-4 px-6 py-4">
        <div>
          <Heading level="h2">Holidays and accept time</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Days with no dispatch deadlines, and how long sellers have to accept an order.
          </Text>
        </div>
        <Link to={`/settings/brands/${b.id}/holidays`} className="text-ui-fg-interactive text-small whitespace-nowrap">
          Edit →
        </Link>
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Shopper sign-in</Heading>
        {field("max_shopper_sessions", "Devices per shopper", "How many devices one account can be signed in on at once, 1 to 20. Signing in on one more signs the oldest one out.", { inputMode: "numeric" })}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Announcement bar</Heading>
        {field("announcement", "Text on the shop's top bar", "One short service fact, up to 120 characters. Leave empty to show the return window.")}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <div>
          <Heading level="h2">Homepage</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Words and photos on the shop&apos;s homepage. Leave a field empty to keep the default. Plain text only.
          </Text>
        </div>
        {HOME_FIELDS.map(([k, label, max]) => (
          <div key={k} className="flex flex-col gap-y-1">
            <Label htmlFor={`home_${k}`} size="small" weight="plus">
              {label}
            </Label>
            {max > 120 && !k.endsWith("_url") ? (
              <Textarea id={`home_${k}`} maxLength={max} value={form.homepage[k]} onChange={(e) => setForm({ ...form, homepage: { ...form.homepage, [k]: e.target.value } })} aria-invalid={!!errors[`home_${k}`]} />
            ) : (
              <Input id={`home_${k}`} maxLength={max} value={form.homepage[k]} onChange={(e) => setForm({ ...form, homepage: { ...form.homepage, [k]: e.target.value } })} aria-invalid={!!errors[`home_${k}`]} />
            )}
            {errors[`home_${k}`] && (
              <Text size="small" className="text-ui-fg-error">
                {errors[`home_${k}`]}
              </Text>
            )}
          </div>
        ))}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Customer support</Heading>
        {field("support_email", "Support email", undefined, { type: "email" })}
        {field("support_phone", "Support phone", undefined, { inputMode: "tel" })}
        {field("support_whatsapp", "Support WhatsApp (optional)", "An Indian mobile number on WhatsApp. Leave empty to hide the WhatsApp link in the help centre.", { inputMode: "tel" })}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <div>
          <Heading level="h2">Grievance officer</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Required by the Consumer Protection (E-Commerce) Rules. Shown in the footer and on the contact and grievance pages.
          </Text>
        </div>
        {field("officer_name", "Name")}
        {field("officer_designation", "Designation", "The officer's job title, e.g. Grievance Officer or Manager, Customer Care.")}
        {field("officer_email", "Email", undefined, { type: "email" })}
        {field("officer_phone", "Phone", undefined, { inputMode: "tel" })}
        {area("officer_address", "Postal address")}
      </Container>

      <div className="flex justify-end gap-x-2">
        <Button type="button" variant="secondary" onClick={() => { setForm(toForm(b)); setErrors({}) }}>
          Discard changes
        </Button>
        <Button type="submit" isLoading={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}

export default BrandEditPage
