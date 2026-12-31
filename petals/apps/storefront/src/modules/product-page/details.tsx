import { ReactNode } from "react"
import type { RefundTerms } from "@lib/data/brand-config"
import type { ProductExtras } from "@lib/data/shop"
import { countryName } from "@lib/util/country-name"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Icon, ProductCard, ProductGrid, ProductGridItem, Signature } from "@modules/ui"
import { SellerDetailsList } from "@modules/ui/components/seller-details"
import { DeliveryCheck } from "./delivery-check"

/*
 * Product page, under the buy box (board #149, design canvas "Product"):
 * why Mike picked it, the promises row, who sells and ships it, and
 * panels for details, size and fit, returns and the label details the
 * Legal Metrology rules require online. "Pairs well with" sits below.
 */

type Attr = { code: string; label: string; unit: string | null; value: unknown }

const show = (v: unknown, unit: string | null) => {
  const text = Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)
  return unit ? `${text} ${unit}` : text
}

function Panel({ id, title, children, open = false }: { id?: string; title: string; children: ReactNode; open?: boolean }) {
  return (
    <details id={id} open={open} className="group border-b border-line">
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between text-label uppercase [&::-webkit-details-marker]:hidden">
        {title}
        <span aria-hidden="true" className="text-[18px] font-normal group-open:hidden">
          +
        </span>
        <span aria-hidden="true" className="hidden text-[18px] font-normal group-open:inline">
          −
        </span>
      </summary>
      <div className="pb-5 text-body-s text-ink">{children}</div>
    </details>
  )
}

function Party({ label, p }: { label: string; p: { name: string; address: string } | null }) {
  if (!p) return null
  return (
    <p>
      <span className="text-ink-muted">{label}: </span>
      {p.name}, {p.address}
    </p>
  )
}

/** What a return costs, from the money rules in force now (EC-285, rule 6(5)); the same words as the return policy. */
function ReturnCosts({ terms, returnable, beauty }: { terms: RefundTerms | null; returnable: boolean; beauty: boolean }) {
  const rows: [string, string | undefined][] = [
    ...(returnable ? ([["If you change your mind", terms?.return_changed_mind], ...(beauty ? [] : [["If the size or fit isn't right", terms?.return_fit]])] as [string, string | undefined][]) : []),
    ["If it arrives damaged, wrong or not as described", terms?.return_seller_fault],
  ]
  return (
    <>
      {rows.some(([, t]) => t) && (
        <dl className="m-0 flex flex-col gap-2 pt-3" data-testid="return-costs">
          {rows.map(([title, t]) =>
            t ? (
              <div key={title}>
                <dt className="text-ink-muted">{title}</dt>
                <dd className="m-0">{t}</dd>
              </div>
            ) : null
          )}
        </dl>
      )}
      <p className="pt-3">
        <LocalizedClientLink href="/returns" className="underline underline-offset-2">
          Return policy and costs
        </LocalizedClientLink>
      </p>
    </>
  )
}

export function ProductStory({
  productId,
  extras,
  attributes,
  description,
  returnWindowDays,
  refundTerms,
  codEnabled,
  beauty = false,
}: {
  productId: string
  extras: ProductExtras | null
  attributes: Attr[]
  description: string | null
  returnWindowDays: number | null
  refundTerms: RefundTerms | null
  codEnabled: boolean
  beauty?: boolean
}) {
  const c = extras?.curation
  const d = extras?.declaration
  const returnable = c?.returnable !== false && (returnWindowDays ?? 0) > 0
  const returnText = returnable
    ? beauty
      ? `Returnable within ${returnWindowDays} days if unopened, seal intact`
      : `Returnable within ${returnWindowDays} days if unused, with tags`
    : "Not returnable"
  const mrps = Object.values(d?.mrp ?? {})
  return (
    <div className="flex flex-col gap-6">
      {c?.why_picked && (
        <div className="flex flex-col gap-2 border-l-2 border-cognac pl-4">
          <p className="text-label uppercase text-ink-muted">Why Mike picked it</p>
          <p className="text-body-l">{c.why_picked}</p>
          <Signature />
        </div>
      )}

      <DeliveryCheck productId={productId} />

      <ul className="flex flex-col gap-3 text-body-s">
        <li className="flex items-start gap-2.5">
          <Icon name="check" size={20} className="shrink-0" />
          Hand-picked by Mike
        </li>
        <li className="flex items-start gap-2.5">
          <Icon name="clock" size={20} className="shrink-0" />
          {returnText}
        </li>
        {c && !extras?.seller?.away_until ? (
          <li className="flex items-start gap-2.5">
            <Icon name="bag" size={20} className="shrink-0" />
            {c.ships_in_days === 0 ? "Ships the same working day" : `Ships in ${c.ships_in_days} working ${c.ships_in_days === 1 ? "day" : "days"}`}
          </li>
        ) : null}
        <li className="flex items-start gap-2.5">
          <Icon name="lock" size={20} className="shrink-0" />
          {codEnabled ? "Pay by UPI, card or net banking, or cash on delivery on orders that allow it" : "Pay by UPI, card or net banking"}
        </li>
      </ul>

      {extras?.seller && (
        <p className="text-body-s text-ink-muted">
          Sold and shipped by <span className="text-ink">{extras.seller.name}</span>
          {extras.seller.city ? `, ${extras.seller.city}` : ""}. Returns go back to the seller.
        </p>
      )}

      <div className="border-t border-line">
        {(description || attributes.length > 0) && (
          <Panel title="Details" open>
            {description && <p className="whitespace-pre-line pb-3">{description}</p>}
            {attributes.length > 0 && (
              <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-x-4 gap-y-1.5">
                {attributes.map((a) => (
                  <div key={a.code} className="contents">
                    <dt className="text-ink-muted">{a.label}</dt>
                    <dd>{show(a.value, a.unit)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Panel>
        )}
        {(c?.size_fit_note || c?.size_guide) && (
          <Panel id="size-and-fit" title="Size and fit">
            {c.size_fit_note && <p className="pb-3">{c.size_fit_note}</p>}
            {c.size_guide && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] border-collapse text-left text-body-s">
                  <thead>
                    <tr>
                      {c.size_guide.columns.map((h) => (
                        <th key={h} scope="col" className="border-b border-ink py-2 pr-4 text-label uppercase">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {c.size_guide.rows.map((r, i) => (
                      <tr key={i}>
                        {r.map((cell, j) => (
                          <td key={j} className="border-b border-line py-2 pr-4 tabular-nums">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        )}
        <Panel title="Returns">
          {beauty ? (
            returnable ? (
              <p>This item can be returned unopened, with its seal intact, within {returnWindowDays} days of delivery. The seller arranges the pickup.</p>
            ) : (
              <p>
                For hygiene reasons this item can&apos;t be returned once delivered. If it arrives damaged, leaking, past its best-before date or not as described, tell us within
                48 hours with photos and we&apos;ll put it right.
              </p>
            )
          ) : returnable ? (
            <p>
              This item can be returned within {returnWindowDays} days of delivery if unused, with its tags and packaging. The seller arranges the pickup, and the
              refund goes to your original payment method.
            </p>
          ) : (
            <p>This item can&apos;t be returned or exchanged. If it arrives damaged or wrong, tell us within 48 hours with photos and we&apos;ll put it right.</p>
          )}
          <ReturnCosts terms={refundTerms} returnable={returnable} beauty={beauty} />
        </Panel>
        {d?.warranty && (
          <Panel title="Warranty">
            <p className="whitespace-pre-line">{d.warranty}</p>
          </Panel>
        )}
        {extras?.seller?.details && (
          <Panel title="Seller details">
            <SellerDetailsList name={extras.seller.name} details={extras.seller.details} />
          </Panel>
        )}
        {d && (
          <Panel title="Label details">
            <div className="flex flex-col gap-1.5">
              {d.generic_name && (
                <p>
                  <span className="text-ink-muted">Product: </span>
                  {d.generic_name}
                </p>
              )}
              {d.net_quantity && (
                <p>
                  <span className="text-ink-muted">Net quantity: </span>
                  {d.net_quantity.value} {d.net_quantity.unit}
                </p>
              )}
              {mrps.length > 0 && (
                <p>
                  <span className="text-ink-muted">MRP: </span>
                  {Math.min(...mrps) === Math.max(...mrps) ? `₹${mrps[0].toLocaleString("en-IN")}` : `₹${Math.min(...mrps).toLocaleString("en-IN")} – ₹${Math.max(...mrps).toLocaleString("en-IN")}`} (incl. of all taxes)
                </p>
              )}
              <Party label="Manufacturer" p={d.manufacturer} />
              <Party label="Packer" p={d.packer} />
              <Party label="Importer" p={d.importer} />
              {d.country_of_origin && (
                <p>
                  <span className="text-ink-muted">Country of origin: </span>
                  {countryName(d.country_of_origin)}
                </p>
              )}
              {extras?.best_before && (
                <p>
                  <span className="text-ink-muted">Best before: </span>
                  {extras.best_before}
                </p>
              )}
              {d.manufactured_on && (
                <p>
                  <span className="text-ink-muted">Month of manufacture: </span>
                  {d.manufactured_on}
                </p>
              )}
              {d.dimensions && (
                <p>
                  <span className="text-ink-muted">Dimensions: </span>
                  {d.dimensions}
                </p>
              )}
              {d.consumer_care && (
                <p>
                  <span className="text-ink-muted">Customer care: </span>
                  {d.consumer_care.name}, {d.consumer_care.phone}, {d.consumer_care.email}, {d.consumer_care.address}
                </p>
              )}
            </div>
          </Panel>
        )}
      </div>
    </div>
  )
}

export function PairsWellWith({ pairs, countryCode }: { pairs: ProductExtras["pairs_with"]; countryCode: string }) {
  if (!pairs.length) return null
  return (
    <section aria-labelledby="pairs-h" className="mt-16 flex flex-col gap-6 border-t border-line pt-12">
      <div className="flex flex-col gap-2">
        <p className="text-label uppercase text-ink-muted">Pairs well with</p>
        <h2 id="pairs-h" className="font-display text-heading-s sm:text-heading">
          Mike would wear it with
        </h2>
      </div>
      <ProductGrid label="Pairs well with">
        {pairs.slice(0, 4).map((p) => (
          <ProductGridItem key={p.id}>
            <ProductCard
              product={{ id: p.id, href: `/${countryCode}/products/${p.handle}`, title: p.title, thumbnail: p.thumbnail, brand: p.brand, category: p.category, why_picked: p.why_picked, price: p.price }}
            />
          </ProductGridItem>
        ))}
      </ProductGrid>
    </section>
  )
}
