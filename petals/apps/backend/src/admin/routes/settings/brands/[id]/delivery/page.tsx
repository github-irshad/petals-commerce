import { Button, Container, Heading, Input, Label, Table, Text, Textarea, toast } from "@medusajs/ui"
import { FormEvent, useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { DELIVERY_ZONES, useBrandConfig, useUpdateBrandConfig, type DeliveryRules, type DeliveryZone, type ZoneRate } from "../../../../../lib/brand-configs"

// Shown when the brand has no rules saved yet; same values as DEFAULT_SHIPPING_RULES (lib/delivery/rules.ts).
const STARTING_RULES: DeliveryRules = {
  provider: "manual",
  slab_g: 500,
  default_item_weight_g: 500,
  volumetric_divisor: 5000,
  max_package_g: 20000,
  fallback_origin_pincode: "682001",
  zones: {
    local: { first_slab: 40, extra_slab: 15, transit_days_min: 1, transit_days_max: 2 },
    regional: { first_slab: 55, extra_slab: 20, transit_days_min: 2, transit_days_max: 4 },
    national: { first_slab: 70, extra_slab: 25, transit_days_min: 3, transit_days_max: 6 },
    special: { first_slab: 100, extra_slab: 35, transit_days_min: 5, transit_days_max: 9 },
  },
  blocked_pincodes: [],
  blocked_prefixes: [],
}

type Form = {
  slab_g: string
  default_item_weight_g: string
  max_package_g: string
  fallback_origin_pincode: string
  zones: Record<DeliveryZone, Record<keyof ZoneRate, string>>
  blocked_pincodes: string
  blocked_prefixes: string
}

const toForm = (r: DeliveryRules): Form => ({
  slab_g: String(r.slab_g),
  default_item_weight_g: String(r.default_item_weight_g),
  max_package_g: String(r.max_package_g),
  fallback_origin_pincode: r.fallback_origin_pincode,
  zones: Object.fromEntries(
    DELIVERY_ZONES.map(([z]) => [z, Object.fromEntries(Object.entries(r.zones[z]).map(([k, v]) => [k, String(v)]))])
  ) as Form["zones"],
  blocked_pincodes: r.blocked_pincodes.join("\n"),
  blocked_prefixes: r.blocked_prefixes.join("\n"),
})

const list = (s: string) => s.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean)
const PIN = /^[1-8]\d{5}$/
const PREFIX = /^[1-8]\d{1,4}$/

function check(f: Form): { errors: Record<string, string>; rules?: Omit<DeliveryRules, "provider" | "volumetric_divisor"> } {
  const errors: Record<string, string> = {}
  const int = (k: string, v: string, min: number, max: number) => {
    const n = Number(v)
    if (!/^\d+(\.\d+)?$/.test(v.trim()) || n < min || n > max) errors[k] = `Enter a number from ${min} to ${max}.`
    return n
  }
  const slab_g = int("slab_g", f.slab_g, 100, 5000)
  const default_item_weight_g = int("default_item_weight_g", f.default_item_weight_g, 10, 30000)
  const max_package_g = int("max_package_g", f.max_package_g, 500, 100000)
  if (!PIN.test(f.fallback_origin_pincode.trim())) errors.fallback_origin_pincode = "Enter a 6-digit PIN code."
  const zones = {} as Record<DeliveryZone, ZoneRate>
  for (const [z] of DELIVERY_ZONES) {
    const r = f.zones[z]
    zones[z] = {
      first_slab: int(`${z}_first_slab`, r.first_slab, 0, 10000),
      extra_slab: int(`${z}_extra_slab`, r.extra_slab, 0, 10000),
      transit_days_min: int(`${z}_transit_days_min`, r.transit_days_min, 0, 30),
      transit_days_max: int(`${z}_transit_days_max`, r.transit_days_max, 0, 30),
    }
    if (!errors[`${z}_transit_days_max`] && zones[z].transit_days_min > zones[z].transit_days_max) errors[`${z}_transit_days_max`] = "Can't be less than the minimum."
  }
  const blocked_pincodes = list(f.blocked_pincodes)
  const badPin = blocked_pincodes.find((p) => !PIN.test(p))
  if (badPin) errors.blocked_pincodes = `"${badPin}" isn't a 6-digit PIN code.`
  const blocked_prefixes = list(f.blocked_prefixes)
  const badPrefix = blocked_prefixes.find((p) => !PREFIX.test(p))
  if (badPrefix) errors.blocked_prefixes = `"${badPrefix}" isn't a 2 to 5 digit prefix.`
  if (Object.keys(errors).length) return { errors }
  return { errors, rules: { slab_g, default_item_weight_g, max_package_g, fallback_origin_pincode: f.fallback_origin_pincode.trim(), zones, blocked_pincodes, blocked_prefixes } }
}

/** Settings → Brands → one brand → Delivery charges (board #87, PRD §5 Delivery). */
const DeliveryRulesPage = () => {
  const { id = "" } = useParams()
  const { data, isLoading, isError, error } = useBrandConfig(id)
  const save = useUpdateBrandConfig(id)
  const [form, setForm] = useState<Form | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const saved = data?.brand_config.shipping_rules ?? null

  useEffect(() => {
    if (data?.brand_config) setForm(toForm(data.brand_config.shipping_rules ?? STARTING_RULES))
  }, [data])

  if (isLoading || (!form && !isError)) return <Container><Text className="text-ui-fg-subtle">Loading delivery charges…</Text></Container>
  if (isError || !form || !data) return <Container><Text className="text-ui-fg-error">{(error as Error)?.message ?? "Couldn't load this brand."}</Text></Container>

  const base = saved ?? STARTING_RULES
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const { errors: errs, rules } = check(form)
    setErrors(errs)
    if (!rules) {
      const n = Object.keys(errs).length
      toast.error(`${n === 1 ? "1 thing needs" : `${n} things need`} fixing.`)
      document.getElementById(Object.keys(errs)[0])?.focus()
      return
    }
    save.mutate(
      { shipping_rules: { provider: "manual", volumetric_divisor: base.volumetric_divisor, ...rules } },
      { onSuccess: () => toast.success("Delivery charges saved. New bags use them straight away."), onError: (err) => toast.error((err as Error).message) }
    )
  }

  const err = (k: string) =>
    errors[k] ? (
      <Text id={`${k}-error`} size="small" className="text-ui-fg-error">
        {errors[k]}
      </Text>
    ) : null
  const num = (k: string, value: string, onChange: (v: string) => void, label: string) => (
    <div className="flex flex-col gap-y-1">
      <Input id={k} aria-label={label} inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `${k}-error` : undefined} />
      {err(k)}
    </div>
  )
  const top = (k: "slab_g" | "default_item_weight_g" | "max_package_g" | "fallback_origin_pincode", label: string, hint: string) => (
    <div className="flex flex-col gap-y-1">
      <Label htmlFor={k} size="small" weight="plus">
        {label}
      </Label>
      <Input id={k} inputMode="numeric" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `${k}-error` : undefined} />
      {err(k) ?? <Text size="small" className="text-ui-fg-subtle">{hint}</Text>}
    </div>
  )
  const setZone = (z: DeliveryZone, k: keyof ZoneRate) => (v: string) => setForm({ ...form, zones: { ...form.zones, [z]: { ...form.zones[z], [k]: v } } })

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-y-3">
      <Container className="flex flex-col gap-y-1 px-6 py-4">
        <Link to={`/settings/brands/${id}`} className="text-ui-fg-subtle text-small">
          ← {data.brand_config.name}
        </Link>
        <Heading level="h1">Delivery charges</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Each seller&apos;s package is charged by zone and weight; the shopper pays the sum. Weight is the higher of actual and volumetric (L × W × H in cm ÷ {base.volumetric_divisor}), charged per slab or part of one.
          {!saved && " Nothing saved yet: these are the starting placeholder rates. Set them against real courier costs before launch."}
        </Text>
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Charges and transit time by zone</Heading>
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Zone</Table.HeaderCell>
              <Table.HeaderCell>First slab (₹)</Table.HeaderCell>
              <Table.HeaderCell>Each extra slab (₹)</Table.HeaderCell>
              <Table.HeaderCell>Transit days, min</Table.HeaderCell>
              <Table.HeaderCell>Transit days, max</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {DELIVERY_ZONES.map(([z, label, hint]) => (
              <Table.Row key={z}>
                <Table.Cell>
                  <Text size="small" weight="plus">{label}</Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">{hint}</Text>
                </Table.Cell>
                <Table.Cell>{num(`${z}_first_slab`, form.zones[z].first_slab, setZone(z, "first_slab"), `${label}: first slab`)}</Table.Cell>
                <Table.Cell>{num(`${z}_extra_slab`, form.zones[z].extra_slab, setZone(z, "extra_slab"), `${label}: each extra slab`)}</Table.Cell>
                <Table.Cell>{num(`${z}_transit_days_min`, form.zones[z].transit_days_min, setZone(z, "transit_days_min"), `${label}: transit days min`)}</Table.Cell>
                <Table.Cell>{num(`${z}_transit_days_max`, form.zones[z].transit_days_max, setZone(z, "transit_days_max"), `${label}: transit days max`)}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
        <Text size="small" className="text-ui-fg-subtle">Transit days are working days (Monday to Saturday), added to the seller&apos;s &quot;ships in&quot; days.</Text>
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Weight</Heading>
        {top("slab_g", "Slab size (grams)", "For example 500: a 1.2 kg package is 3 slabs.")}
        {top("default_item_weight_g", "Weight for items without one (grams)", "Used until the seller enters the product's weight.")}
        {top("max_package_g", "Heaviest package (grams)", "Heavier packages can't be delivered at these rates.")}
        {top("fallback_origin_pincode", "Ship-from PIN code for sellers without a pickup address", "Only demo and test sellers should need it.")}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading level="h2">Where we don&apos;t deliver</Heading>
        {(["blocked_pincodes", "blocked_prefixes"] as const).map((k) => (
          <div key={k} className="flex flex-col gap-y-1">
            <Label htmlFor={k} size="small" weight="plus">
              {k === "blocked_pincodes" ? "PIN codes" : "PIN prefixes (2 to 5 digits)"}
            </Label>
            <Textarea id={k} rows={3} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `${k}-error` : undefined} />
            {err(k) ?? (
              <Text size="small" className="text-ui-fg-subtle">
                {k === "blocked_pincodes" ? "One per line or separated by commas." : "For example 744 blocks every PIN code starting 744."} Shoppers see &quot;We don&apos;t deliver to this PIN code yet&quot;.
              </Text>
            )}
          </div>
        ))}
      </Container>

      <div className="flex justify-end gap-x-2">
        <Button type="button" variant="secondary" onClick={() => { setForm(toForm(base)); setErrors({}) }}>
          Discard changes
        </Button>
        <Button type="submit" isLoading={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}

export default DeliveryRulesPage
