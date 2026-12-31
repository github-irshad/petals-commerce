import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FormEvent, useEffect, useState } from "react"

/**
 * Legal Metrology details on each product page (board #29). A product can't
 * be approved until these are complete; this is where an admin fills them.
 */
type Party = { name: string; address: string }
type Declaration = {
  generic_name?: string | null
  manufacturer?: Party | null
  packer?: Party | null
  importer?: Party | null
  country_of_origin?: string | null
  net_quantity?: { value: number; unit: string } | null
  mrp?: Record<string, number> | null
  consumer_care?: { name: string; phone: string; email: string; address: string } | null
  warranty?: string | null
}

const UNITS = ["piece", "pair", "set", "g", "kg", "ml", "l", "m", "cm"]

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json" } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = String(body?.message ?? "")
    throw new Error(/^Invalid request/i.test(msg) ? "Some values aren't in the right format." : msg || "Something went wrong.")
  }
  return body as T
}

const ProductDeclaration = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const client = useQueryClient()
  const key = ["sbm-declaration", product.id]
  const { data, isLoading, isError } = useQuery({
    queryKey: key,
    queryFn: () =>
      call<{ declaration: Declaration | null; variants: { id: string; title: string; price: number | null }[]; missing: string[] }>(
        `/admin/v1/products/${product.id}/declaration`
      ),
  })
  const save = useMutation({
    mutationFn: (body: object) => call<{ missing: string[] }>(`/admin/v1/products/${product.id}/declaration`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (r) => {
      client.invalidateQueries({ queryKey: key })
      client.invalidateQueries({ queryKey: ["sbm-listing", product.id] })
      toast.success(r.missing.length ? "Saved. Some details are still missing." : "Legal details complete.")
      setEditing(false)
    },
    onError: (e) => toast.error((e as Error).message),
  })
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState<Record<string, string>>({})
  const variants = data?.variants ?? []

  useEffect(() => {
    const d = data?.declaration
    setF({
      generic_name: d?.generic_name ?? "",
      maker_name: d?.manufacturer?.name ?? "",
      maker_address: d?.manufacturer?.address ?? "",
      country: d?.country_of_origin ?? "IN",
      importer_name: d?.importer?.name ?? "",
      importer_address: d?.importer?.address ?? "",
      qty: d?.net_quantity ? String(d.net_quantity.value) : "1",
      unit: d?.net_quantity?.unit ?? "piece",
      warranty: d?.warranty ?? "",
      care_name: d?.consumer_care?.name ?? "",
      care_phone: d?.consumer_care?.phone ?? "",
      care_email: d?.consumer_care?.email ?? "",
      care_address: d?.consumer_care?.address ?? "",
      ...Object.fromEntries((data?.variants ?? []).map((v) => [`mrp_${v.id}`, d?.mrp?.[v.id] ? String(d.mrp[v.id]) : ""])),
    })
  }, [data])

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const field = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <div className="flex flex-col gap-y-1">
      <Label htmlFor={`dec-${k}`} size="small" weight="plus">{label}</Label>
      <Input id={`dec-${k}`} value={f[k] ?? ""} onChange={set(k)} {...props} />
    </div>
  )

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const mrp = Object.fromEntries(
      variants.filter((v) => f[`mrp_${v.id}`]).map((v) => [v.id, Number(f[`mrp_${v.id}`])])
    )
    const body: Record<string, unknown> = {
      ...(f.generic_name.trim() ? { generic_name: f.generic_name.trim() } : {}),
      ...(f.maker_name.trim() && f.maker_address.trim() ? { manufacturer: { name: f.maker_name.trim(), address: f.maker_address.trim() } } : {}),
      country_of_origin: f.country.trim(),
      ...(f.importer_name.trim() && f.importer_address.trim() ? { importer: { name: f.importer_name.trim(), address: f.importer_address.trim() } } : {}),
      net_quantity: { value: Number(f.qty), unit: f.unit },
      warranty: f.warranty.trim() || null,
      ...(f.care_name.trim() && f.care_phone.trim() && f.care_email.trim() && f.care_address.trim()
        ? { consumer_care: { name: f.care_name.trim(), phone: f.care_phone.trim(), email: f.care_email.trim(), address: f.care_address.trim() } }
        : {}),
      ...(Object.keys(mrp).length ? { mrp } : {}),
    }
    save.mutate(body)
  }

  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Legal details</Heading>
        {!editing && <Button size="small" variant="transparent" onClick={() => setEditing(true)}>Edit</Button>}
      </div>
      {isLoading ? (
        <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
      ) : isError ? (
        <Text size="small" className="text-ui-fg-error">Couldn't load the legal details.</Text>
      ) : data!.missing.length ? (
        <ul className="list-disc pl-4">
          {data!.missing.map((m) => (
            <li key={m}><Text size="small" className="text-ui-fg-error">{m}</Text></li>
          ))}
        </ul>
      ) : (
        <Text size="small">Complete: MRP, net quantity, manufacturer, country of origin and customer care are set.</Text>
      )}
      {editing && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-y-3">
          {field("generic_name", "Common or generic name")}
          {field("maker_name", "Manufacturer or packer")}
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="dec-maker_address" size="small" weight="plus">Their address</Label>
            <Textarea id="dec-maker_address" value={f.maker_address ?? ""} onChange={set("maker_address")} />
          </div>
          {field("country", "Country of origin (2 letters, e.g. IN)", { maxLength: 2 })}
          {f.country && f.country.toUpperCase() !== "IN" && (
            <>
              {field("importer_name", "Importer")}
              {field("importer_address", "Importer's address")}
            </>
          )}
          <div className="grid grid-cols-2 gap-2">
            {field("qty", "Net quantity", { inputMode: "decimal" })}
            <div className="flex flex-col gap-y-1">
              <Label size="small" weight="plus">Unit</Label>
              <Select value={f.unit} onValueChange={(v) => setF({ ...f, unit: v })}>
                <Select.Trigger><Select.Value /></Select.Trigger>
                <Select.Content>{UNITS.map((u) => <Select.Item key={u} value={u}>{u}</Select.Item>)}</Select.Content>
              </Select>
            </div>
          </div>
          {variants.map((v) => field(`mrp_${v.id}`, `MRP (₹) · ${v.title}${v.price ? ` (selling ₹${v.price})` : ""}`, { inputMode: "numeric" }))}
          {field("warranty", "Warranty, or \"No warranty\"", { maxLength: 500, placeholder: "e.g. 6 months against stitching defects" })}
          {field("care_name", "Customer care name")}
          {field("care_phone", "Customer care phone")}
          {field("care_email", "Customer care email", { type: "email" })}
          {field("care_address", "Customer care address")}
          <div className="flex gap-2">
            <Button size="small" type="submit" isLoading={save.isPending}>Save</Button>
            <Button size="small" variant="secondary" type="button" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ id: "sbm-product-declaration", zone: "product.details.side" })

export default ProductDeclaration
