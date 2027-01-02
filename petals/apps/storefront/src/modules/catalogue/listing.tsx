import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { CapsLabel, EmptyState, ProductCard, ProductGrid, ProductGridItem, type ProductCardData } from "@modules/ui"
import SortSelect from "./sort-select"
import { ActiveChips, FilterAside, FilterSheetButton } from "./filter-panel"
import type { FilterGroup } from "./filters"

/*
 * Category and search listing (board #144, design canvas "Listing"):
 * breadcrumb, kicker, title and intro, product count, sort, the grid and
 * "Showing N of M" with Load more. All state lives in the URL
 * (?sort=…&page=…), so it can be shared and works without JavaScript.
 * The filter panel (#145) fills the left column.
 */
export const PAGE_SIZE = 20
export const SORTS = [
  { value: "featured", label: "Mike's order" },
  { value: "newest", label: "Newest first" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
] as const
export type Sort = (typeof SORTS)[number]["value"]

export function parseSort(v: string | string[] | undefined): Sort {
  return SORTS.some((s) => s.value === v) ? (v as Sort) : "featured"
}
export function parsePage(v: string | string[] | undefined) {
  const n = Number.parseInt(String(v ?? "1"), 10)
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 25) : 1
}

export function Listing({
  basePath,
  crumbs,
  kicker,
  title,
  intro,
  cards,
  count,
  sort,
  page,
  filters,
  query = {},
  emptyAction,
  empty,
  above,
  noResults,
}: {
  /** e.g. /categories/footwear (without the country) */
  basePath: string
  crumbs: { label: string; href?: string }[]
  kicker: string
  title: string
  intro?: string | null
  cards: ProductCardData[]
  count: number
  sort: Sort
  page: number
  /** The filter panel (#145): groups, the active chips and how many are on. */
  filters?: { groups: FilterGroup[]; chips: { key: string; value: string; label: string }[]; active: number }
  /** Current URL parameters other than sort and page, kept by Load more. */
  query?: Record<string, string[]>
  /** Wording when nothing is found without filters (default: the category message). */
  empty?: { title: string; text: string }
  /** Shown under the heading: the search box, or a main category's sub-categories. */
  above?: React.ReactNode
  /** Replaces the whole empty area when nothing is found and no filter is on (search, #147). */
  noResults?: React.ReactNode
  emptyAction: { label: string; href: string }
}) {
  const shown = cards.length
  const more = new URLSearchParams()
  for (const [k, vals] of Object.entries(query)) vals.forEach((v) => more.append(k, v))
  if (sort !== "featured") more.set("sort", sort)
  more.set("page", String(page + 1))
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-5 sm:px-8 lg:px-12">
      <nav aria-label="Breadcrumb" className="pb-4 text-[12px] leading-[18px] text-ink-muted">
        <ol className="flex flex-wrap gap-1">
          {crumbs.map((c, i) => (
            <li key={`${c.label}-${i}`} className="flex gap-1">
              {i > 0 && <span aria-hidden="true">/</span>}
              {c.href ? (
                <LocalizedClientLink href={c.href} className="underline-offset-2 hover:underline">
                  {c.label}
                </LocalizedClientLink>
              ) : (
                <span aria-current="page" className="text-ink">
                  {c.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <div className="flex flex-col gap-2.5 pb-6 sm:pb-8">
        <CapsLabel>{kicker}</CapsLabel>
        <h1 className="font-display text-display-l-phone sm:text-display-l">{title}</h1>
        {intro && <p className="max-w-[620px] text-body text-ink-muted">{intro}</p>}
        {above}
      </div>

      <div className="flex flex-col gap-8 lg:flex-row lg:gap-10">
        {filters && <FilterAside groups={filters.groups} basePath={basePath} />}
        <section aria-label="Products" className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
            <div className="flex items-center gap-3">
              {filters && <FilterSheetButton groups={filters.groups} basePath={basePath} active={filters.active} count={count} />}
              <p className="text-body-s text-ink-muted" aria-live="polite">
                {count} {count === 1 ? "product" : "products"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {/* E-Commerce Rules 5(3)(f), EC-284 */}
              <LocalizedClientLink href="/how-products-are-ordered" className="inline-flex min-h-6 items-center text-[12px] leading-[18px] text-ink-muted underline underline-offset-2">
                How products are ordered
              </LocalizedClientLink>
              <SortSelect basePath={basePath} value={sort} options={SORTS.map((s) => [s.value, s.label])} />
            </div>
          </div>
          {filters && <ActiveChips chips={filters.chips} basePath={basePath} />}
          {count === 0 ? (
            <div className="py-10">
              {noResults && !filters?.active ? (
                noResults
              ) : filters?.active ? (
                <EmptyState headingLevel={2} label="0 results" title="Nothing matches these filters" primary={{ label: "Clear all filters", href: `/${countryCodeOf(emptyAction.href)}${basePath}` }}>
                  Try removing a filter or two.
                </EmptyState>
              ) : (
                <EmptyState headingLevel={2} label={title} title={empty?.title ?? "Nothing here yet"} primary={emptyAction}>
                  {empty?.text ?? "Mike is still choosing for this category. Have a look at what's new in the meantime."}
                </EmptyState>
              )}
            </div>
          ) : (
            <>
              <ProductGrid label={title} className="pt-6">
                {cards.map((p, i) => (
                  <ProductGridItem key={p.href}>
                    <ProductCard product={p} priority={i < 4} sizes="(min-width: 1024px) 22vw, (min-width: 600px) 33vw, 50vw" />
                  </ProductGridItem>
                ))}
              </ProductGrid>
              <div className="mx-auto flex max-w-[320px] flex-col items-center gap-3 pt-12">
                <p className="text-body-s text-ink-muted">
                  Showing {shown} of {count}
                </p>
                <div aria-hidden="true" className="h-0.5 w-full bg-line">
                  <div className="h-0.5 bg-ink" style={{ width: `${Math.round((shown / Math.max(count, 1)) * 100)}%` }} />
                </div>
                {shown < count && (
                  <LocalizedClientLink href={`${basePath}?${more}`} scroll={false} className="mt-1 inline-flex min-h-12 items-center border border-ink px-8 text-button uppercase text-ink">
                    Load more
                  </LocalizedClientLink>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

/** "/in/..." → "in" (the empty-state links carry the country already). */
function countryCodeOf(href: string) {
  return href.split("/")[1] ?? "in"
}
