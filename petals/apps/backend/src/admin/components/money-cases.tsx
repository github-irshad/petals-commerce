import { Checkbox, Input, Table, Text } from "@medusajs/ui"
import { inr, readAmount, sharesText, type CancelCase, type CaseRules, type ShippedCase } from "../lib/money-rules"

/*
 * Who pays when a package is cancelled, refused or returned (#267), as one
 * table: a row per case, the shopper's and the seller's percent of each cost
 * (we pay the rest), whether the seller still pays our fees, and a charge on
 * top. The server checks everything again.
 */

const COSTS = [
  { key: "forward", label: "Courier to the shopper" },
  { key: "return", label: "Courier back" },
  { key: "gateway", label: "Payment charge" },
] as const

const CASES: { id: keyof CaseRules; label: string; shipped: boolean; cod?: boolean }[] = [
  { id: "shopper_cancelled", label: "Shopper cancels before it ships", shipped: false },
  { id: "seller_cancelled", label: "Seller cancels", shipped: false },
  { id: "return_changed_mind", label: "Return: changed their mind", shipped: true },
  { id: "return_fit", label: "Return: size or fit", shipped: true },
  { id: "return_seller_fault", label: "Return: damaged, wrong or not as expected", shipped: true },
  { id: "refused_prepaid", label: "Paid online, refused at the door", shipped: true },
  { id: "not_reached_prepaid", label: "Paid online, wrong address or nobody there", shipped: true },
  { id: "refused_cod", label: "Cash on delivery, refused or not reached", shipped: true, cod: true },
  { id: "courier_failed", label: "Courier failed, lost or damaged it", shipped: true },
]

type CaseText = { keep_fees: boolean; seller_charge: string; shares: Record<string, string> }
export type CasesText = Record<string, CaseText>

export const casesAsText = (cases: CaseRules): CasesText =>
  Object.fromEntries(
    CASES.map(({ id, shipped }) => {
      const c = cases[id] as ShippedCase
      const shares = shipped ? Object.fromEntries(COSTS.flatMap(({ key }) => (["shopper", "seller"] as const).map((who) => [`${key}.${who}`, String(c[key][who])]))) : {}
      return [id, { keep_fees: c.keep_fees, seller_charge: String(c.seller_charge), shares }]
    })
  )

/** The rules typed, or the message for the first thing that is wrong. */
export function readCases(typed: CasesText): CaseRules | string {
  const out: Record<string, CancelCase | ShippedCase> = {}
  for (const { id, label, shipped } of CASES) {
    const t = typed[id]
    const charge = readAmount(t.seller_charge, 10_000)
    if (charge === null) return `${label}: the charge to the seller must be from ₹0 to ₹10,000, with at most 2 decimals.`
    const base = { keep_fees: t.keep_fees, seller_charge: charge }
    if (!shipped) {
      out[id] = base
      continue
    }
    const shares: Record<string, { shopper: number; seller: number }> = {}
    for (const c of COSTS) {
      const shopper = readAmount(t.shares[`${c.key}.shopper`], 100)
      const seller = readAmount(t.shares[`${c.key}.seller`], 100)
      if (shopper === null || seller === null) return `${label}, ${c.label.toLowerCase()}: enter percentages from 0 to 100.`
      if (shopper + seller > 100) return `${label}, ${c.label.toLowerCase()}: the shopper and the seller together can't pay more than 100%.`
      shares[c.key] = { shopper, seller }
    }
    out[id] = { ...base, ...shares } as ShippedCase
  }
  return out as CaseRules
}

export function CasesFields({ value, onChange }: { value: CasesText; onChange: (v: CasesText) => void }) {
  const set = (id: string, patch: Partial<CaseText>) => onChange({ ...value, [id]: { ...value[id], ...patch } })
  return (
    <div className="flex flex-col gap-y-2">
      <Text size="small" className="text-ui-fg-subtle">
        Percent of each cost the shopper and the seller pay; we pay the rest. The shopper&apos;s part comes off their refund, so on cash on delivery it is only recorded.
      </Text>
      <div className="overflow-x-auto">
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Case</Table.HeaderCell>
              {COSTS.map((c) => <Table.HeaderCell key={c.key}>{c.label} (shopper / seller %)</Table.HeaderCell>)}
              <Table.HeaderCell>Seller still pays our fees</Table.HeaderCell>
              <Table.HeaderCell>Charge to the seller (₹)</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {CASES.map(({ id, label, shipped }) => (
              <Table.Row key={id}>
                <Table.Cell className="min-w-48 whitespace-normal py-2">{label}</Table.Cell>
                {COSTS.map((c) => (
                  <Table.Cell key={c.key}>
                    {shipped ? (
                      <div className="flex gap-1">
                        {(["shopper", "seller"] as const).map((who) => (
                          <Input
                            key={who}
                            size="small"
                            className="w-16"
                            inputMode="decimal"
                            aria-label={`${label}: ${who}'s percent of ${c.label.toLowerCase()}`}
                            value={value[id].shares[`${c.key}.${who}`]}
                            onChange={(e) => set(id, { shares: { ...value[id].shares, [`${c.key}.${who}`]: e.target.value } })}
                          />
                        ))}
                      </div>
                    ) : "–"}
                  </Table.Cell>
                ))}
                <Table.Cell>
                  <Checkbox aria-label={`${label}: the seller still pays our fees`} checked={value[id].keep_fees} onCheckedChange={(v) => set(id, { keep_fees: v === true })} />
                </Table.Cell>
                <Table.Cell>
                  <Input size="small" className="w-20" inputMode="decimal" aria-label={`${label}: charge to the seller in rupees`} value={value[id].seller_charge} onChange={(e) => set(id, { seller_charge: e.target.value })} />
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </div>
    </div>
  )
}

export const CasesSummary = ({ cases }: { cases: CaseRules }) => (
  <div className="flex flex-col gap-y-1">
    {CASES.map(({ id, label, shipped, cod }) => {
      const c = cases[id] as ShippedCase
      const costs = shipped ? `courier out: ${sharesText(c.forward)}; courier back: ${sharesText(c.return)}${cod ? "" : `; payment charge: ${sharesText(c.gateway)}`}; ` : ""
      return (
        <Text key={id} size="small" className="text-ui-fg-subtle">
          <span className="text-ui-fg-base">{label}.</span> {costs}our fees: {c.keep_fees ? "kept" : "given back"}
          {c.seller_charge > 0 ? `; seller charged ${inr(c.seller_charge)}` : ""}
        </Text>
      )
    })}
  </div>
)
