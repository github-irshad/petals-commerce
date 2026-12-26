import { metadataFor } from "@lib/util/seo"
import { listShopProducts } from "@lib/data/shop"
import { Listing, PAGE_SIZE, parsePage, parseSort } from "@modules/catalogue/listing"
import { buildFilters } from "@modules/catalogue/build-filters"

export const generateMetadata = metadataFor({
  title: "Shop everything",
  description: "Clothing, footwear, bags, skin and hair care: everything Mike has picked, from brands we trust and verified sellers.",
  path: "/store",
})

/** All products ("Shop new in" from the homepage), same layout as a category (#144). */
export default async function StorePage(props: {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { countryCode } = await props.params
  const sp = await props.searchParams
  const sort = parseSort(sp.sort)
  const page = parsePage(sp.page)
  const filters = await buildFilters(sp)
  const results = await Promise.all(
    Array.from({ length: page }, (_, i) => listShopProducts({ ...filters.api, sort, limit: PAGE_SIZE, offset: i * PAGE_SIZE }, countryCode))
  )
  if (results.some((r) => r === null)) throw new Error("Couldn't load products")
  const count = results[0]!.count
  return (
    <Listing
      basePath="/store"
      crumbs={[{ label: "Home", href: "/" }, { label: "Shop everything" }]}
      kicker={`Shop · ${count} ${count === 1 ? "product" : "products"}`}
      title="Everything Mike picked"
      intro="Every product here was chosen by Mike and is sold by a verified seller."
      cards={results.flatMap((r) => r!.cards)}
      count={count}
      sort={sort}
      page={page}
      filters={{ groups: filters.groups, chips: filters.chips, active: filters.active }}
      query={filters.query}
      emptyAction={{ label: "Back to home", href: `/${countryCode}` }}
    />
  )
}
