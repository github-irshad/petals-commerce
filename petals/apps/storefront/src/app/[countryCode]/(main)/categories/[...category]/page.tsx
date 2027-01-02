import { Metadata } from "next"
import { notFound } from "next/navigation"
import { sdk } from "@lib/config"
import { categoryHref, listShopCategories, listShopProducts } from "@lib/data/shop"
import { buildBreadcrumbs, toJsonLd } from "@lib/util/product-structured-data"
import { metaDescription, pageMetadata } from "@lib/util/seo"
import { getSiteOrigin } from "@lib/util/site"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Listing, PAGE_SIZE, parsePage, parseSort } from "@modules/catalogue/listing"
import { buildFilters } from "@modules/catalogue/build-filters"

type Props = {
  params: Promise<{ category: string[]; countryCode: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

type Category = {
  id: string
  name: string
  handle: string
  description: string | null
  parent_category: { name: string; handle: string; parent_category?: { name: string; handle: string } | null } | null
}

async function getCategory(handle: string): Promise<Category | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(handle)) return null
  try {
    const { product_categories } = await sdk.client.fetch<{ product_categories: Category[] }>("/store/product-categories", {
      query: { handle, fields: "id,name,handle,description,parent_category.name,parent_category.handle,parent_category.parent_category.name,parent_category.parent_category.handle" },
      next: { revalidate: 300, tags: ["categories"] },
      cache: "force-cache",
    })
    return product_categories[0] ?? null
  } catch {
    return null
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { category, countryCode } = await props.params
  const c = await getCategory(category[category.length - 1])
  if (!c) return { title: "Page not found" }
  return pageMetadata({
    title: c.name,
    description: metaDescription(c.description, `${c.name}, hand-picked by Mike from brands we trust and sold by verified sellers.`),
    countryCode,
    path: `/categories/${c.handle}`,
  })
}

/** Category page (board #144, design canvas "Listing"). Server-rendered. A main category also links to its sub-categories (EC-334). */
export default async function CategoryPage(props: Props) {
  const { category, countryCode } = await props.params
  const sp = await props.searchParams
  const c = await getCategory(category[category.length - 1])
  if (!c) notFound()
  const sort = parseSort(sp.sort)
  const page = parsePage(sp.page)
  const [filters, categories] = await Promise.all([buildFilters(sp, c.id), listShopCategories()])
  const subs = categories.find((m) => m.id === c.id)?.children ?? []

  // "Load more" shows pages 1..N, fetched in parallel, so the URL alone rebuilds the list.
  const results = await Promise.all(
    Array.from({ length: page }, (_, i) => listShopProducts({ ...filters.api, category_id: c.id, sort, limit: PAGE_SIZE, offset: i * PAGE_SIZE }, countryCode))
  )
  if (results.some((r) => r === null)) throw new Error("Couldn't load products")
  const count = results[0]!.count
  const cards = results.flatMap((r) => r!.cards)

  const parents = [c.parent_category?.parent_category, c.parent_category].filter((p): p is { name: string; handle: string } => !!p)
  const breadcrumbs = buildBreadcrumbs(await getSiteOrigin(), [
    { name: "Home", path: `/${countryCode}` },
    ...[...parents, c].map((p) => ({ name: p.name, path: `/${countryCode}/categories/${p.handle}` })),
  ])
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(breadcrumbs) }} />
      <Listing
        basePath={`/categories/${c.handle}`}
        crumbs={[{ label: "Home", href: "/" }, ...parents.map((p) => ({ label: p.name, href: `/categories/${p.handle}` })), { label: c.name }]}
        kicker={`Shop · ${count} ${count === 1 ? "product" : "products"}`}
        title={c.name}
        intro={c.description}
        above={
          subs.length > 0 && (
            <nav aria-label={`${c.name} categories`} className="flex flex-wrap gap-2 pt-2">
              {subs.map((s) => (
                <LocalizedClientLink
                  key={s.id}
                  href={categoryHref(s)}
                  className="inline-flex min-h-11 items-center border border-line bg-surface-0 px-4 text-body-s text-ink hover:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
                >
                  {s.name}
                </LocalizedClientLink>
              ))}
            </nav>
          )
        }
        cards={cards}
        count={count}
        sort={sort}
        page={page}
        filters={{ groups: filters.groups, chips: filters.chips, active: filters.active }}
        query={filters.query}
        emptyAction={{ label: "See what's new", href: `/${countryCode}` }}
      />
    </>
  )
}
