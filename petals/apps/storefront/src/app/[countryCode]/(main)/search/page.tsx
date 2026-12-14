import { Metadata } from "next"
import { listCategories } from "@lib/data/categories"
import { listShopProducts } from "@lib/data/shop"
import { STORE_NAME } from "@lib/util/site"
import { buildFilters } from "@modules/catalogue/build-filters"
import { Listing, PAGE_SIZE, parsePage, parseSort } from "@modules/catalogue/listing"
import SearchBox from "@modules/catalogue/search-box"

type Props = {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const getQuery = (q?: string | string[]) => ((Array.isArray(q) ? q[0] : q) ?? "").trim().slice(0, 80)

export async function generateMetadata(props: Props): Promise<Metadata> {
  const q = getQuery((await props.searchParams).q)
  return { title: q ? `"${q}" · Search · ${STORE_NAME}` : `Search · ${STORE_NAME}`, robots: { index: false, follow: true } }
}

/**
 * Search (board #146): the category layout with a debounced search box.
 * Shared filters and a Category choice; a category's own filters (size,
 * type…) appear once one is picked. Query, category and filters live in the URL.
 */
export default async function SearchPage(props: Props) {
  const { countryCode } = await props.params
  const sp = await props.searchParams
  const q = getQuery(sp.q)
  const sort = parseSort(sp.sort)
  const page = parsePage(sp.page)

  const categories = await listCategories({ fields: "id,name,handle,rank,parent_category_id", parent_category_id: "null" }).catch(() => [])
  const options = (categories ?? [])
    .filter((c) => !c.parent_category_id)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((c) => ({ value: c.handle, label: c.name, id: c.id }))
  const picked = typeof sp.category === "string" ? options.find((o) => o.value === sp.category) : undefined
  const filters = await buildFilters(sp, picked?.id, { categories: options.map(({ value, label }) => ({ value, label })) })

  const searchable = q.length >= 2
  const results = searchable
    ? await Promise.all(
        Array.from({ length: page }, (_, i) =>
          listShopProducts({ ...filters.api, q, ...(picked ? { category_id: picked.id } : {}), sort, limit: PAGE_SIZE, offset: i * PAGE_SIZE }, countryCode)
        )
      )
    : []
  if (results.some((r) => r === null)) throw new Error("Couldn't load products")
  const count = results[0]?.count ?? 0

  return (
    <Listing
      basePath="/search"
      crumbs={[{ label: "Home", href: "/" }, { label: "Search" }]}
      kicker="Search results"
      title={searchable ? `Results for "${q}"` : "Search"}
      above={<SearchBox initial={q} />}
      cards={results.flatMap((r) => r!.cards)}
      count={count}
      sort={sort}
      page={page}
      filters={searchable ? { groups: filters.groups, chips: filters.chips, active: filters.active } : undefined}
      query={{ ...filters.query, ...(q ? { q: [q] } : {}) }}
      empty={
        searchable
          ? { title: `Nothing for "${q}" yet`, text: "Try a different word, a brand or a category." }
          : { title: "What are you looking for?", text: "Type at least two letters: a product, a brand or a category." }
      }
      emptyAction={{ label: "See Mike's picks", href: `/${countryCode}/store?mikes_pick=true` }}
    />
  )
}
