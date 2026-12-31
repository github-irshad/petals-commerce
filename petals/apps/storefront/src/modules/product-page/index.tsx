import dynamic from "next/dynamic"
import { HttpTypes } from "@medusajs/types"
import type { RefundTerms } from "@lib/data/brand-config"
import type { ProductExtras } from "@lib/data/shop"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Skeleton } from "@modules/ui"
import BuyBox, { type BuyOption, type BuyVariant } from "./buy-box"
import { PairsWellWith, ProductStory } from "./details"
import { KeyFacts, LabBlock, unitPrice } from "./beauty"

// Gallery is the heaviest client piece: load it separately (CLAUDE.md, #148).
const Gallery = dynamic(() => import("./gallery"), {
  loading: () => <Skeleton className="aspect-[4/5] w-full" />,
})

/** Product page (board #148, design canvas "Product"): photos left, details right; one column on phones. */
export default function ProductView({
  product,
  extras,
  attributes,
  returnWindowDays,
  refundTerms,
  codEnabled,
  countryCode,
}: {
  product: HttpTypes.StoreProduct
  extras: ProductExtras | null
  attributes: { code: string; label: string; type: string; unit: string | null; value: unknown }[]
  returnWindowDays: number | null
  refundTerms: RefundTerms | null
  codEnabled: boolean
  countryCode: string
}) {
  const category = product.categories?.[0]
  const beauty = extras?.layout === "beauty"
  const images = [...(product.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((i) => i.url)
  if (!images.length && product.thumbnail) images.push(product.thumbnail)

  const options: BuyOption[] = (product.options ?? []).map((o) => ({ title: o.title, values: (o.values ?? []).map((v) => v.value) }))
  const variants: BuyVariant[] = (product.variants ?? []).map((v) => {
    const cp = v.calculated_price
    const price = cp?.calculated_amount ?? null
    // Never Medusa's original_amount: the old price must be the lowest of the 30 days before the sale (#280).
    const was = extras?.was_prices?.[v.id]
    const inStock = !v.manage_inventory || !!v.allow_backorder || (v.inventory_quantity ?? 0) > 0
    return {
      id: v.id,
      options: Object.fromEntries((v.options ?? []).map((o) => [o.option?.title ?? "", o.value])),
      price,
      original_price: was && was.price === price ? was.was : null,
      in_stock: inStock,
      low_stock: extras?.low_stock?.[v.id] ?? null,
    }
  })

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 pb-12 pt-5 sm:px-8 lg:px-12 lg:pb-16">
      <nav aria-label="Breadcrumb" className="pb-5 text-[12px] leading-[18px] text-ink-muted">
        <ol className="flex flex-wrap gap-1">
          <li>
            <LocalizedClientLink href="/" className="underline-offset-2 hover:underline">
              Home
            </LocalizedClientLink>
          </li>
          {category && (
            <li className="flex gap-1">
              <span aria-hidden="true">/</span>
              <LocalizedClientLink href={`/categories/${category.handle}`} className="underline-offset-2 hover:underline">
                {category.name}
              </LocalizedClientLink>
            </li>
          )}
          <li className="flex gap-1">
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-ink">
              {product.title}
            </span>
          </li>
        </ol>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-14">
        <Gallery images={images} title={product.title} pick={!!extras?.curation.is_mikes_pick} />
        <section aria-label="Product details" className="flex flex-col gap-6 lg:sticky lg:top-28 lg:self-start">
          <div className="flex flex-col gap-2">
            {extras?.brand && <p className="text-label uppercase text-ink-muted">{extras.brand.name}</p>}
            <h1 className="font-display text-display-l-phone sm:text-display-l">{product.title}</h1>
          </div>
          {beauty && extras && <KeyFacts extras={extras} attributes={attributes} />}
          <BuyBox
            productId={product.id}
            options={options}
            variants={variants}
            title={product.title}
            awayUntil={extras?.seller?.away_until ?? null}
            hasSizeGuide={!!(extras?.curation.size_guide || extras?.curation.size_fit_note)}
            unitPrice={beauty && variants.length === 1 ? unitPrice(variants[0].price, extras?.declaration?.net_quantity) : null}
          />
          {beauty && extras?.lab_report && <LabBlock report={extras.lab_report} reportHref={`/api/products/${product.id}/lab-report`} />}
          <ProductStory productId={product.id} extras={extras} attributes={beauty ? attributes.filter((a) => a.code !== "skin_type" && a.code !== "hair_type") : attributes} description={product.description ?? null} returnWindowDays={returnWindowDays} refundTerms={refundTerms} codEnabled={codEnabled} beauty={beauty} />
        </section>
      </div>
      <PairsWellWith pairs={extras?.pairs_with ?? []} countryCode={countryCode} />
    </div>
  )
}
