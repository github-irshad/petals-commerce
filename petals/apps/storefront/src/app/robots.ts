import { getSiteOrigin } from "@lib/util/site"
import type { MetadataRoute } from "next"

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await getSiteOrigin()

  // Staging: crawlers must be able to read each page's "noindex" header, so nothing is blocked here.
  if (process.env.SEARCH_INDEXING === "off") return { rules: { userAgent: "*", allow: "/" } }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/*/cart",
        "/*/checkout",
        "/*/account",
        "/*/order/",
        "/*/newsletter/",
        "/api/",
        "/buy/",
      ],
    },
    sitemap: `${origin}/sitemap.xml`,
  }
}
