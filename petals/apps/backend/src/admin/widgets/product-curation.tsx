import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Badge, Button, Container, Heading, Input, Label, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

/**
 * Mike's curation on each product page (board #84): Mike's pick, why he
 * picked it, size and fit, size guide, "Pairs well with", returnable and
 * ships-in days. The storefront product page shows all of these.
 */
type Curation = {
  is_mikes_pick: boolean
  why_picked: string | null
  size_fit_note: string | null
  size_guide: { columns: string[]; rows: string[][] } | null
  pairs_with_product_ids: string[]
  returnable: boolean
  ships_in_days: number
}
type Pair = { id: string; title: string; thumbnail: string | null; status: string }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json" } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = String(body?.message ?? "")
    throw new Error(/^Invalid request/i.test(msg) ? "Some values aren't in the right format." : msg || "Something went wrong.")
  }
  return body as T
}

// Size guide as plain text: first line is the header, one size per line, cells split by "|".
const guideToText = (g: Curation["size_guide"]) => (g ? [g.columns, ...g.rows].map((r) => r.join(" | ")).join("\n") : "")
const textToGuide = (t: string): Curation["size_guide"] => {
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.split("|").map((c) => c.trim()))
  return lines.length ? { columns: lines[0], rows: lines.slice(1) } : null
}

const ProductCuration = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const client = useQueryClient()
  const key = ["sbm-curation", product.id]
  const { data, isLoading, isError } = useQuery({
    queryKey: key,
    queryFn: () => call<{ curation: Curation; pairs_with: Pair[] }>(`/admin/v1/products/${product.id}/curation`),
  })
  const [form, setForm] = useState<Curation | null>(null)
  const [guide, setGuide] = useState("")
  const [pairs, setPairs] = useState<Pair[]>([])
  const [search, setSearch] = useState("")
  useEffect(() => {
    if (!data) return
    setForm(data.curation)
    setGuide(guideToText(data.curation.size_guide))
    setPairs(data.pairs_with)
  }, [data])

  const found = useQuery({
    queryKey: ["sbm-curation-search", search],
    enabled: search.trim().length >= 2,
    queryFn: () => call<{ products: Pair[] }>(`/admin/products?q=${encodeURIComponent(search.trim())}&limit=8&fields=id,title,thumbnail,status`),
  })

  const save = useMutation({
    mutationFn: (body: object) => call(`/admin/v1/products/${product.id}/curation`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: key })
      toast.success("Curation saved.")
    },
    onError: (e) => toast.error((e as Error).message),
  })

  if (isLoading || !form) {
    return (
      <Container className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">{isError ? "Couldn't load the curation. Refresh to try again." : "Loading curation…"}</Text>
      </Container>
    )
  }
  const set = <K extends keyof Curation>(k: K, v: Curation[K]) => setForm({ ...form, [k]: v })

  return (
    <Container className="flex flex-col gap-y-4 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Curation</Heading>
        {form.is_mikes_pick && <Badge color="green">Mike's pick</Badge>}
      </div>
      <div className="flex items-center gap-x-2">
        <Switch id="cur-pick" checked={form.is_mikes_pick} onCheckedChange={(v) => set("is_mikes_pick", v)} />
        <Label htmlFor="cur-pick">Mike's pick</Label>
      </div>
      <div className="flex flex-col gap-y-1">
        <Label htmlFor="cur-why">Why Mike picked it ({(form.why_picked ?? "").length}/160)</Label>
        <Textarea id="cur-why" maxLength={160} value={form.why_picked ?? ""} onChange={(e) => set("why_picked", e.target.value || null)} />
      </div>
      <div className="flex flex-col gap-y-1">
        <Label htmlFor="cur-fit">Size and fit note</Label>
        <Input id="cur-fit" maxLength={300} value={form.size_fit_note ?? ""} onChange={(e) => set("size_fit_note", e.target.value || null)} />
      </div>
      <div className="flex flex-col gap-y-1">
        <Label htmlFor="cur-guide">Size guide</Label>
        <Text size="xsmall" className="text-ui-fg-subtle">First line is the header, then one size per line. Separate columns with |, e.g. "Size | Bust | Length".</Text>
        <Textarea id="cur-guide" rows={5} className="font-mono" value={guide} onChange={(e) => setGuide(e.target.value)} />
      </div>
      <div className="flex flex-col gap-y-2">
        <Label>Pairs well with (up to 6)</Label>
        {pairs.map((p) => (
          <div key={p.id} className="flex items-center justify-between rounded-md border px-3 py-2">
            <Text size="small">
              {p.title}
              {p.status !== "published" && <span className="text-ui-fg-subtle"> (not live, hidden from shoppers)</span>}
            </Text>
            <Button size="small" variant="transparent" onClick={() => setPairs(pairs.filter((x) => x.id !== p.id))}>Remove</Button>
          </div>
        ))}
        {pairs.length < 6 && (
          <>
            <Input placeholder="Search products to add" value={search} onChange={(e) => setSearch(e.target.value)} />
            {(found.data?.products ?? [])
              .filter((p) => p.id !== product.id && !pairs.some((x) => x.id === p.id))
              .map((p) => (
                <Button key={p.id} size="small" variant="secondary" className="justify-start" onClick={() => { setPairs([...pairs, p]); setSearch("") }}>
                  + {p.title}
                </Button>
              ))}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-x-2">
          <Switch id="cur-ret" checked={form.returnable} onCheckedChange={(v) => set("returnable", v)} />
          <Label htmlFor="cur-ret">Returnable</Label>
        </div>
        <div className="flex items-center gap-x-2">
          <Label htmlFor="cur-ships">Ships in</Label>
          <Input id="cur-ships" type="number" min={1} max={15} className="w-20" value={form.ships_in_days} onChange={(e) => set("ships_in_days", Number(e.target.value))} />
          <Text size="small">days</Text>
        </div>
      </div>
      <div className="flex justify-end">
        <Button
          size="small"
          isLoading={save.isPending}
          onClick={() =>
            save.mutate({
              is_mikes_pick: form.is_mikes_pick,
              why_picked: form.why_picked?.trim() || null,
              size_fit_note: form.size_fit_note?.trim() || null,
              size_guide: textToGuide(guide),
              pairs_with_product_ids: pairs.map((p) => p.id),
              returnable: form.returnable,
              ships_in_days: form.ships_in_days,
            })
          }
        >
          Save curation
        </Button>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.after" })

export default ProductCuration
