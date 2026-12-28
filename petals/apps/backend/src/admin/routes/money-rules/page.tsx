import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ReceiptPercent } from "@medusajs/icons"
import { Button, Container, Heading, Input, Label, StatusBadge, Switch, Table, Text, toast, usePrompt } from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { CasesFields, CasesSummary, casesAsText, readCases } from "../../components/money-cases"
import { inr, MONEY_PAGE_SIZE, readAmount, useMoneyRules, usePublishMoneyRules, useRemovePlannedMoneyRules, whoPaysText, type CostRules, type MoneyRules, type MoneyVersion, type PayoutRules } from "../../lib/money-rules"

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })

type NumberField = { key: string; label: string; hint: string; max: number; range: string }

const DISCOUNT_FIELDS: (NumberField & { key: keyof MoneyRules["discounts"] })[] = [
  { key: "platform_share_percent", label: "Our share of a coupon (%)", hint: "100: we pay all of it. 0: the seller does. A coupon can set its own on its page.", max: 100, range: "from 0 to 100" },
  { key: "max_percent", label: "Most we pay for coupons (%)", hint: "Of the items' value before the coupon. Codes above it are refused.", max: 100, range: "from 0 to 100" },
  { key: "influencer_min_cart_value", label: "Minimum bag for influencer codes (₹)", hint: "Items before the coupon, without delivery. A code can set its own.", max: 1_000_000, range: "from ₹0 to ₹10,00,000" },
]

type CostField = NumberField & { key: keyof CostRules }
const COST_FIELDS: CostField[] = [
  { key: "return_courier", label: "Courier back to the seller (₹)", hint: "What one returned or refused package is charged as.", max: 10_000, range: "from ₹0 to ₹10,000" },
  { key: "gateway_percent", label: "Payment charge (%)", hint: "What the payment provider keeps of a payment, GST included.", max: 10, range: "from 0 to 10" },
]

/** Only for the profit per order (#203): nobody is charged these. */
const ESTIMATE_FIELDS: CostField[] = [
  { key: "courier_out", label: "Courier to the shopper (₹)", hint: "What our courier costs us per package. The shopper pays the delivery charge, not this.", max: 10_000, range: "from ₹0 to ₹10,000" },
  { key: "packaging", label: "Packaging (₹)", hint: "Per package, if we pay for it.", max: 10_000, range: "from ₹0 to ₹10,000" },
  { key: "running", label: "Running costs (₹)", hint: "Per order: hosting, SMS, handling returns.", max: 10_000, range: "from ₹0 to ₹10,000" },
]

const PAYOUT_FIELDS: (NumberField & { key: keyof PayoutRules })[] = [
  { key: "days_after_delivery", label: "Pay sellers after (days)", hint: "Whole days after delivery. Never before the order's return window has closed.", max: 60, range: "from 0 to 60" },
]

const summary = (r: MoneyRules) => [
  `Coupons: ${whoPaysText(r.discounts.platform_share_percent).toLowerCase()}, up to ${r.discounts.max_percent}% of the item value`,
  `Influencer codes need a bag of at least ${inr(r.discounts.influencer_min_cart_value)}`,
  `Courier back ${inr(r.costs.return_courier)} per package, payment charge ${r.costs.gateway_percent}%`,
  `Refused cash on delivery: the courier cost ${r.refusals.charge_next_order ? "goes on the shopper's next order" : "is only recorded, not charged"}`,
  `Our estimated costs: courier out ${inr(r.costs.courier_out)}, packaging ${inr(r.costs.packaging)}, running costs ${inr(r.costs.running)} per order`,
  `Sellers are paid ${r.payouts.days_after_delivery} days after delivery, once the return window has closed`,
]

function NumberInput({ field, value, onChange }: { field: NumberField; value: string; onChange: (v: string) => void }) {
  const id = `money-${field.key}`
  return (
    <div className="flex w-64 flex-col gap-y-1">
      <Label size="small" htmlFor={id}>{field.label}</Label>
      <Input id={id} size="small" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-hint`} />
      <Text id={`${id}-hint`} size="xsmall" className="text-ui-fg-subtle">{field.hint}</Text>
    </div>
  )
}

const asText = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]))

/** The numbers typed, or the message for the first one that is wrong. */
function readNumbers<K extends string>(fields: (NumberField & { key: K })[], typed: Record<string, string>): Record<K, number> | string {
  const out = {} as Record<K, number>
  for (const f of fields) {
    const n = readAmount(typed[f.key] ?? "", f.max)
    if (n === null) return `${f.label}: enter a number ${f.range}, with at most 2 decimals.`
    out[f.key] = n
  }
  return out
}

function PublishForm({ start, onDone }: { start: MoneyRules; onDone: () => void }) {
  const [discounts, setDiscounts] = useState<Record<string, string>>(() => asText(start.discounts))
  const [costs, setCosts] = useState<Record<string, string>>(() => asText(start.costs))
  const [payouts, setPayouts] = useState<Record<string, string>>(() => asText(start.payouts))
  const [chargeRefusals, setChargeRefusals] = useState(start.refusals.charge_next_order)
  const [cases, setCases] = useState(() => casesAsText(start.cases))
  const [date, setDate] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const publish = usePublishMoneyRules()
  const prompt = usePrompt()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const d = readNumbers(DISCOUNT_FIELDS, discounts)
    if (typeof d === "string") return setError(d)
    const k = readNumbers([...COST_FIELDS, ...ESTIMATE_FIELDS], costs)
    if (typeof k === "string") return setError(k)
    const p = readNumbers(PAYOUT_FIELDS, payouts)
    if (typeof p === "string") return setError(p)
    if (!Number.isInteger(p.days_after_delivery)) return setError("Pay sellers after: enter whole days.")
    const c = readCases(cases)
    if (typeof c === "string") return setError(c)
    const from = date ? `${date}T00:00:00+05:30` : null
    const sure = await prompt({
      title: from ? "Plan these rules?" : "Start these rules now?",
      description: `They apply to orders placed ${from ? `from ${when(from)}` : "from now on"}. Earlier orders keep their own rules. Published rules can't be edited afterwards.`,
      confirmText: "Publish rules",
    })
    if (!sure) return
    publish.mutate(
      { rules: { discounts: d, costs: k, cases: c, payouts: p, refusals: { charge_next_order: chargeRefusals } }, ...(from ? { effective_from: from } : {}), ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          toast.success(from ? "Rules planned." : "New rules are in force.")
          onDone()
        },
        onError: (err) => setError((err as Error).message),
      }
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-y-6 px-6 py-4">
      <div className="flex flex-col gap-y-3">
        <Heading level="h3">Coupons</Heading>
        <div className="flex flex-wrap gap-4">
          {DISCOUNT_FIELDS.map((f) => (
            <NumberInput key={f.key} field={f} value={discounts[f.key]} onChange={(v) => setDiscounts({ ...discounts, [f.key]: v })} />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-y-3">
        <Heading level="h3">Cancelled, refused and returned packages</Heading>
        <div className="flex flex-wrap gap-4">
          {COST_FIELDS.map((f) => (
            <NumberInput key={f.key} field={f} value={costs[f.key]} onChange={(v) => setCosts({ ...costs, [f.key]: v })} />
          ))}
        </div>
        <CasesFields value={cases} onChange={setCases} />
        <div className="flex items-start gap-x-3">
          <Switch id="money-refusals" checked={chargeRefusals} onCheckedChange={setChargeRefusals} aria-describedby="money-refusals-hint" />
          <div className="flex max-w-2xl flex-col gap-y-1">
            <Label size="small" htmlFor="money-refusals">Charge a refused cash on delivery package on the shopper&apos;s next order</Label>
            <Text id="money-refusals-hint" size="xsmall" className="text-ui-fg-subtle">
              The delivery charge plus the courier back, as its own line they see before paying. Applies to orders placed while this is on. Ask a lawyer before switching it on for real shoppers.
            </Text>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-y-3">
        <Heading level="h3">Our costs, estimated</Heading>
        <Text size="small" className="text-ui-fg-subtle">Used on the Order profit page. Nobody is charged these.</Text>
        <div className="flex flex-wrap gap-4">
          {ESTIMATE_FIELDS.map((f) => (
            <NumberInput key={f.key} field={f} value={costs[f.key]} onChange={(v) => setCosts({ ...costs, [f.key]: v })} />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-y-3">
        <Heading level="h3">Seller payouts</Heading>
        <div className="flex flex-wrap gap-4">
          {PAYOUT_FIELDS.map((f) => (
            <NumberInput key={f.key} field={f} value={payouts[f.key]} onChange={(v) => setPayouts({ ...payouts, [f.key]: v })} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="flex w-52 flex-col gap-y-1">
          <Label size="small" htmlFor="money-date">Start date (optional)</Label>
          <Input id="money-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Text size="xsmall" className="text-ui-fg-subtle">Midnight India time. Empty: starts now.</Text>
        </div>
        <div className="flex min-w-52 flex-1 flex-col gap-y-1">
          <Label size="small" htmlFor="money-note">Note (optional, only for our team)</Label>
          <Input id="money-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      {error && <Text size="small" role="alert" className="text-ui-fg-error">{error}</Text>}
      <div className="flex gap-2">
        <Button type="submit" isLoading={publish.isPending}>Publish rules</Button>
        <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  )
}

const Summary = ({ rules }: { rules: MoneyRules }) => (
  <div className="flex flex-col gap-y-1">
    {summary(rules).map((t) => (
      <Text key={t} size="small" className="text-ui-fg-subtle">{t}</Text>
    ))}
  </div>
)

/** /app/money-rules: who pays for what, apart from the seller fees (board #266, #267). */
const MoneyRulesPage = () => {
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState(false)
  const { data, isLoading, isError, error } = useMoneyRules(page * MONEY_PAGE_SIZE)
  const remove = useRemovePlannedMoneyRules()
  const prompt = usePrompt()

  const removePlan = async (v: MoneyVersion) => {
    if (!(await prompt({ title: "Remove these planned rules?", description: `They were due to start ${when(v.effective_from)}. The rules in force stay as they are.`, confirmText: "Remove" }))) return
    remove.mutate(v.id, { onSuccess: () => toast.success("Planned rules removed."), onError: (e) => toast.error((e as Error).message) })
  }

  if (isLoading) return <Container><Text className="text-ui-fg-subtle">Loading money rules…</Text></Container>
  if (isError || !data) return <Container><Text className="text-ui-fg-error">{(error as Error)?.message}</Text></Container>
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
          <div className="flex max-w-2xl flex-col gap-y-1">
            <Heading level="h1">Money rules</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Who pays for what, apart from the seller fees. Each order keeps the rules in force when it was placed.
            </Text>
          </div>
          {!editing && <Button size="small" onClick={() => setEditing(true)}>Change rules</Button>}
        </div>
        {editing ? (
          <PublishForm start={data.current.rules} onDone={() => setEditing(false)} />
        ) : (
          <div className="flex flex-col gap-y-3 px-6 py-4">
            <Text size="small" weight="plus">{data.current.effective_from ? `In force since ${when(data.current.effective_from)}` : "Starting rules (placeholders until you publish your own)"}</Text>
            <Summary rules={data.current.rules} />
            <CasesSummary cases={data.current.rules.cases} />
          </div>
        )}
      </Container>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Versions</Heading>
        </div>
        {data.versions.length === 0 ? (
          <Text className="px-6 py-8 text-ui-fg-subtle">No changes yet. The starting rules apply.</Text>
        ) : (
          <>
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Starts</Table.HeaderCell>
                  <Table.HeaderCell>Rules</Table.HeaderCell>
                  <Table.HeaderCell>Note</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell />
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {data.versions.map((v) => {
                  const planned = new Date(v.effective_from) > new Date()
                  const inForce = v.id === data.current.version
                  return (
                    <Table.Row key={v.id}>
                      <Table.Cell>{when(v.effective_from)}</Table.Cell>
                      <Table.Cell className="whitespace-normal py-3">
                        <Summary rules={v.rules} />
                        <details className="mt-1">
                          <summary className="txt-small cursor-pointer">Cancelled, refused and returned packages</summary>
                          <CasesSummary cases={v.rules.cases} />
                        </details>
                      </Table.Cell>
                      <Table.Cell className="max-w-[240px] whitespace-normal text-ui-fg-subtle">{v.note ?? "–"}</Table.Cell>
                      <Table.Cell>
                        <StatusBadge color={planned ? "orange" : inForce ? "green" : "grey"}>{planned ? "Planned" : inForce ? "In force" : "Ended"}</StatusBadge>
                      </Table.Cell>
                      <Table.Cell>{planned && <Button size="small" variant="transparent" onClick={() => removePlan(v)}>Remove</Button>}</Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table>
            <Table.Pagination
              count={data.count}
              pageSize={MONEY_PAGE_SIZE}
              pageIndex={page}
              pageCount={Math.max(1, Math.ceil(data.count / MONEY_PAGE_SIZE))}
              canPreviousPage={page > 0}
              canNextPage={(page + 1) * MONEY_PAGE_SIZE < data.count}
              previousPage={() => setPage(page - 1)}
              nextPage={() => setPage(page + 1)}
            />
          </>
        )}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Money rules", icon: ReceiptPercent })

export default MoneyRulesPage
