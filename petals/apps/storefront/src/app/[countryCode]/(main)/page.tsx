import { Metadata } from "next"

import { listCategories } from "@lib/data/categories"
import { listShopBrands, listShopProducts } from "@lib/data/shop"
import { listRegions } from "@lib/data/regions"
import { toJsonLd } from "@lib/util/product-structured-data"
import { getSiteOrigin, listCountryCodes, STORE_NAME } from "@lib/util/site"
import { pageMetadata } from "@lib/util/seo"
import { buildReturnPolicy } from "@lib/util/store-policies"
import { Brands, CategoryTiles, Hero, MeetMike, ProductRow, Promises } from "@modules/home/sections"
import { NewsletterSignup } from "@modules/home/newsletter"
import { getBrandConfig } from "@lib/data/brand-config"

export const revalidate = 60

const DESCRIPTION = "Fashion, footwear, bags and beauty from brands we trust. Every product hand-picked by Mike, sold by verified sellers."

export async function generateMetadata(props: { params: Promise<{ countryCode: string }> }): Promise<Metadata> {
  const { countryCode } = await props.params
  const [origin, regions] = await Promise.all([getSiteOrigin(), listRegions()])
  return {
    ...pageMetadata({ title: `${STORE_NAME} · Hand-picked by Mike`, absoluteTitle: true, description: DESCRIPTION, countryCode, path: "" }),
    alternates: {
      canonical: `${origin}/${countryCode}`,
      languages: {
        ...Object.fromEntries(listCountryCodes(regions).map((code) => [`en-${code.toUpperCase()}`, `${origin}/${code}`])),
        "x-default": origin,
      },
    },
  }
}

/** Homepage (board #143, design canvas "Home"). Server-rendered; every section hides itself when it has nothing to show. */
export default async function Home(props: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await props.params
  const [picks, newest, brands, categories, origin, brand] = await Promise.all([
    listShopProducts({ mikes_pick: "true", limit: 4 }, countryCode),
    listShopProducts({ sort: "newest", limit: 8 }, countryCode),
    listShopBrands(),
    listCategories({ fields: "id,name,handle,rank,parent_category_id,metadata", parent_category_id: "null" }).catch(() => []),
    getSiteOrigin(),
    getBrandConfig(),
  ])
  const home = brand?.homepage ?? {}

  const tiles = (categories ?? [])
    .filter((c) => typeof c.metadata?.nav_rank === "number")
    .sort((a, b) => Number(a.metadata!.nav_rank) - Number(b.metadata!.nav_rank))
    .map((c) => ({ label: typeof c.metadata?.nav_label === "string" ? c.metadata.nav_label : c.name, href: `/categories/${c.handle}` }))

  const homeUrl = `${origin}/${countryCode}`
  const structuredData = [
    { "@context": "https://schema.org", "@type": "Organization", name: STORE_NAME, url: origin, logo: `${origin}/apple-icon.png`, hasMerchantReturnPolicy: buildReturnPolicy(brand?.return_window_days ?? null, countryCode) },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: STORE_NAME,
      url: homeUrl,
      potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${homeUrl}/search?q={search_term_string}` }, "query-input": "required name=search_term_string" },
    },
  ]

  const pickIds = new Set((picks?.cards ?? []).map((c) => c.href))
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(structuredData) }} />
      <Hero home={home} />
      <CategoryTiles categories={tiles} />
      <ProductRow label="Mike's picks" title={home.picks_title ?? "This week, these made the cut"} cards={picks?.cards ?? []} viewAll="/store" />
      <MeetMike home={home} />
      <ProductRow label="New in" title={home.newest_title ?? "Just arrived"} cards={(newest?.cards ?? []).filter((c) => !pickIds.has(c.href)).slice(0, 4)} viewAll="/store" />
      <Brands brands={brands} />
      <NewsletterSignup />
      <Promises />
    </>
  )
}
