import { defineRouteConfig } from "@medusajs/admin-sdk"
import { CurrencyDollar } from "@medusajs/icons"
import { Button, Container, Heading, Input, Label, Select, StatusBadge, Table, Text, toast, usePrompt } from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { FEE_PAGE_SIZE, useCategoryPaths, useFees, usePublishFees, useRemovePlannedFees, type FeeBand, type FeeRules, type FeeVersion } from "../../lib/fees"

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })
const bandText = (bands: FeeBand[]) =>
  bands.map((b, i) => `${bands.length === 1 ? "" : b.up_to === null ? `Above ${inr(bands[i - 1].up_to ?? 0)}: ` : `Up to ${inr(b.up_to)}: `}${b.percent}% + ${inr(b.fixed_fee)}`)

type BandText = { up_to: string; percent: string; fixed_fee: string }
type Form = { base: BandText[]; categories: { category_id: string; bands: BandText[] }[] }
const bandsToForm = (bands: FeeBand[]): BandText[] => bands.map((b) => ({ up_to: b.up_to === null ? "" : String(b.up_to), percent: String(b.percent), fixed_fee: String(b.fixed_fee) }))
const toForm = (r: FeeRules): Form => ({ base: bandsToForm(r.base), categories: r.categories.map((c) => ({ category_id: c.category_id, bands: bandsToForm(c.bands) })) })

const amount = (v: string, max: number) => (/^\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= max ? Number(v) : null)

function readBands(bands: BandText[], where: string): FeeBand[] | string {
  const out: FeeBand[] = []
  for (const [i, b] of bands.entries()) {
    const last = i === bands.length - 1
    const percent = amount(b.percent, 50)
    const fixed_fee = amount(b.fixed_fee, 1000)
    const up_to = last ? null : amount(b.up_to, 10_000_000)
    if (percent === null) return `${where}: enter a commission from 0 to 50%, with at most 2 decimals.`
    if (fixed_fee === null) return `${where}: enter a fixed fee from ₹0 to ₹1,000, with at most 2 decimals.`
    if (!last && (up_to === null || up_to <= (out[i - 1]?.up_to ?? 0))) return `${where}: each price band must end above the one before it.`
    out.push({ up_to, percent, fixed_fee })
  }
  return out
}

function BandsEditor({ label, bands, onChange }: { label: string; bands: BandText[]; onChange: (b: BandText[]) => void }) {
  const set = (i: number, patch: Partial<BandText>) => onChange(bands.map((b, n) => (n === i ? { ...b, ...patch } : b)))
  return (
    <div className="flex flex-col gap-y-2">
      {bands.map((b, i) => {
        const last = i === bands.length - 1
        return (
          <div key={i} className="flex flex-wrap items-end gap-3">
            <div className="flex w-40 flex-col gap-y-1">
              <Label size="xsmall">{last ? "Item price" : "Item price up to (₹)"}</Label>
              {last ? (
                <Text size="small" className="flex h-8 items-center text-ui-fg-subtle">
                  {bands.length === 1 ? "Any price" : `Above ₹${bands[i - 1].up_to || "…"}`}
                </Text>
              ) : (
                <Input size="small" inputMode="decimal" aria-label={`${label}, band ${i + 1}: price up to`} value={b.up_to} onChange={(e) => set(i, { up_to: e.target.value })} />
              )}
            </div>
            <div className="flex w-32 flex-col gap-y-1">
              <Label size="xsmall">Commission (%)</Label>
              <Input size="small" inputMode="decimal" aria-label={`${label}, band ${i + 1}: commission percent`} value={b.percent} onChange={(e) => set(i, { percent: e.target.value })} />
            </div>
            <div className="flex w-32 flex-col gap-y-1">
              <Label size="xsmall">Fixed fee (₹)</Label>
              <Input size="small" inputMode="decimal" aria-label={`${label}, band ${i + 1}: fixed fee`} value={b.fixed_fee} onChange={(e) => set(i, { fixed_fee: e.target.value })} />
            </div>
            {!last && (
              <Button type="button" size="small" variant="transparent" onClick={() => onChange(bands.filter((_, n) => n !== i))}>
                Remove band
              </Button>
            )}
          </div>
        )
      })}
      {bands.length < 10 && (
        <div>
          <Button type="button" size="small" variant="secondary" onClick={() => onChange([...bands.slice(0, -1), { ...bands[bands.length - 1], up_to: "" }, bands[bands.length - 1]])}>
            Add price band
          </Button>
        </div>
      )}
    </div>
  )
}

function PublishForm({ start, onDone }: { start: FeeRules; onDone: () => void }) {
  const [form, setForm] = useState<Form>(() => toForm(start))
  const [date, setDate] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const categories = useCategoryPaths()
  const publish = usePublishFees()
  const prompt = usePrompt()
  const nameOf = (id: string) => categories.data?.find((c) => c.id === id)?.path ?? "Category"
  const free = (categories.data ?? []).filter((c) => !form.categories.some((x) => x.category_id === c.id))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const base = readBands(form.base, "All categories")
    if (typeof base === "string") return setError(base)
    const own: FeeRules["categories"] = []
    for (const c of form.categories) {
      const bands = readBands(c.bands, nameOf(c.category_id))
      if (typeof bands === "string") return setError(bands)
      own.push({ category_id: c.category_id, bands })
    }
    const sure = await prompt({
      title: date ? "Plan these fees?" : "Start these fees now?",
      description: `They apply to orders placed ${date ? `from ${when(`${date}T00:00:00+05:30`)}` : "from now on"}. Earlier orders keep their own fees. Published fees can't be edited afterwards.`,
      confirmText: "Publish fees",
    })
    if (!sure) return
    publish.mutate(
      { rules: { base, categories: own }, ...(date ? { effective_from: `${date}T00:00:00+05:30` } : {}), ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          toast.success(date ? "Fees planned." : "New fees are in force.")
          onDone()
        },
        onError: (err) => setError((err as Error).message),
      }
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-y-6 px-6 py-4">
      <Text size="small" className="text-ui-fg-subtle">
        The seller agreement tells sellers today's fees. Before raising them, publish a new agreement version and give sellers time to accept it.
      </Text>
      <div className="flex flex-col gap-y-2">
        <Heading level="h3">All categories</Heading>
        <BandsEditor label="All categories" bands={form.base} onChange={(base) => setForm({ ...form, base })} />
      </div>
      {form.categories.map((c, i) => (
        <div key={c.category_id} className="flex flex-col gap-y-2">
          <div className="flex items-center justify-between gap-3">
            <Heading level="h3">{nameOf(c.category_id)}</Heading>
            <Button type="button" size="small" variant="transparent" onClick={() => setForm({ ...form, categories: form.categories.filter((_, n) => n !== i) })}>
              Remove category
            </Button>
          </div>
          <BandsEditor label={nameOf(c.category_id)} bands={c.bands} onChange={(bands) => setForm({ ...form, categories: form.categories.map((x, n) => (n === i ? { ...x, bands } : x)) })} />
        </div>
      ))}
      <div className="flex max-w-md flex-col gap-y-1">
        <Label size="small">Different fees for a category</Label>
        {categories.isError ? (
          <Text size="small" className="text-ui-fg-error">{(categories.error as Error).message}</Text>
        ) : (
          <Select value="" disabled={!free.length} onValueChange={(id) => id && setForm({ ...form, categories: [...form.categories, { category_id: id, bands: form.base.map((b) => ({ ...b })) }] })}>
            <Select.Trigger aria-label="Add a category with its own fees">
              <Select.Value placeholder={categories.isLoading ? "Loading categories…" : free.length ? "Choose a category" : "No more categories"} />
            </Select.Trigger>
            <Select.Content>
              {free.map((c) => (
                <Select.Item key={c.id} value={c.id}>
                  {c.path}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        )}
        <Text size="xsmall" className="text-ui-fg-subtle">Also covers its sub-categories, unless they have their own fees.</Text>
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="flex w-52 flex-col gap-y-1">
          <Label size="small" htmlFor="fee-date">Start date (optional)</Label>
          <Input id="fee-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Text size="xsmall" className="text-ui-fg-subtle">Midnight India time. Empty: starts now.</Text>
        </div>
        <div className="flex min-w-52 flex-1 flex-col gap-y-1">
          <Label size="small" htmlFor="fee-note">Note (optional, only for our team)</Label>
          <Input id="fee-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      {error && <Text size="small" role="alert" className="text-ui-fg-error">{error}</Text>}
      <div className="flex gap-2">
        <Button type="submit" isLoading={publish.isPending}>Publish fees</Button>
        <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

function Rules({ rules, nameOf }: { rules: FeeRules; nameOf: (id: string) => string }) {
  return (
    <div className="flex flex-col gap-y-2">
      {[{ category_id: "", bands: rules.base }, ...rules.categories].map((c) => (
        <div key={c.category_id || "base"}>
          <Text size="small" weight="plus">{c.category_id ? nameOf(c.category_id) : rules.categories.length ? "All other categories" : "All categories"}</Text>
          {bandText(c.bands).map((t) => (
            <Text key={t} size="small" className="text-ui-fg-subtle">{t}</Text>
          ))}
        </div>
      ))}
    </div>
  )
}

/** /app/seller-fees: commission and fixed fees by category and price (board #119). */
const SellerFeesPage = () => {
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState(false)
  const { data, isLoading, isError, error } = useFees(page * FEE_PAGE_SIZE)
  const categories = useCategoryPaths()
  const remove = useRemovePlannedFees()
  const prompt = usePrompt()
  const nameOf = (id: string) => categories.data?.find((c) => c.id === id)?.path ?? (categories.isLoading ? "…" : "Deleted category")

  const removePlan = async (v: FeeVersion) => {
    if (!(await prompt({ title: "Remove these planned fees?", description: `They were due to start ${when(v.effective_from)}. The fees in force stay as they are.`, confirmText: "Remove" }))) return
    remove.mutate(v.id, { onSuccess: () => toast.success("Planned fees removed."), onError: (e) => toast.error((e as Error).message) })
  }

  if (isLoading) return <Container><Text className="text-ui-fg-subtle">Loading fees…</Text></Container>
  if (isError || !data) return <Container><Text className="text-ui-fg-error">{(error as Error)?.message}</Text></Container>
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
          <div className="flex max-w-2xl flex-col gap-y-1">
            <Heading level="h1">Seller fees</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              What we keep from each sale: a commission on every item and one fixed fee per package (the highest among its items), plus {data.gst_percent}% GST. Each order keeps the fees in force when it was placed.
            </Text>
          </div>
          {!editing && <Button size="small" onClick={() => setEditing(true)}>Change fees</Button>}
        </div>
        {editing ? (
          <PublishForm start={data.current.rules} onDone={() => setEditing(false)} />
        ) : (
          <div className="flex flex-col gap-y-3 px-6 py-4">
            <Text size="small" weight="plus">In force {data.current.effective_from ? `since ${when(data.current.effective_from)}` : "since launch"}</Text>
            <Rules rules={data.current.rules} nameOf={nameOf} />
          </div>
        )}
      </Container>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Versions</Heading>
        </div>
        {data.versions.length === 0 ? (
          <Text className="px-6 py-8 text-ui-fg-subtle">No changes yet. The launch fees apply.</Text>
        ) : (
          <>
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Starts</Table.HeaderCell>
                  <Table.HeaderCell>Fees</Table.HeaderCell>
                  <Table.HeaderCell>Note</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell />
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {data.versions.map((v) => {
                  const planned = new Date(v.effective_from) > new Date()
                  return (
                    <Table.Row key={v.id}>
                      <Table.Cell>{when(v.effective_from)}</Table.Cell>
                      <Table.Cell className="whitespace-normal py-3"><Rules rules={v.rules} nameOf={nameOf} /></Table.Cell>
                      <Table.Cell className="max-w-[240px] whitespace-normal text-ui-fg-subtle">{v.note ?? "–"}</Table.Cell>
                      <Table.Cell>
                        <StatusBadge color={planned ? "orange" : v.id === data.current.version ? "green" : "grey"}>{planned ? "Planned" : v.id === data.current.version ? "In force" : "Ended"}</StatusBadge>
                      </Table.Cell>
                      <Table.Cell>
                        {planned && <Button size="small" variant="transparent" onClick={() => removePlan(v)}>Remove</Button>}
                      </Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table>
            <Table.Pagination
              count={data.count}
              pageSize={FEE_PAGE_SIZE}
              pageIndex={page}
              pageCount={Math.max(1, Math.ceil(data.count / FEE_PAGE_SIZE))}
              canPreviousPage={page > 0}
              canNextPage={(page + 1) * FEE_PAGE_SIZE < data.count}
              previousPage={() => setPage(page - 1)}
              nextPage={() => setPage(page + 1)}
            />
          </>
        )}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Seller fees", icon: CurrencyDollar })

export default SellerFeesPage
