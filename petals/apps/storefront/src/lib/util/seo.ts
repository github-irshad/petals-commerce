import "server-only"
import type { Metadata } from "next"
import { STORE_NAME } from "./site"

/*
 * Titles, descriptions and share previews (board #59). The root layout adds
 * "· Selected by Mike" to every page title, so pages give only their own part.
 * A page's openGraph replaces the layout's completely (Next merges shallowly),
 * so everything a preview needs is set here.
 */

/** Our own 1200×630 picture, for pages without a photo. */
export const SHARE_IMAGE = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Selected by Mike: things worth keeping. Fashion and beauty, hand-picked by Mike.",
}

/** Plain text of at most `max` characters, cut at a word. Seller text can hold line breaks or tags. */
export function metaDescription(text: string | null | undefined, fallback: string, max = 160) {
  const clean = (text ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!clean) return fallback
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max - 1)
  const space = cut.lastIndexOf(" ")
  return `${cut.slice(0, space > max / 2 ? space : undefined).replace(/[\s,;:.–-]+$/, "")}…`
}

type Page = {
  title: string
  description: string
  countryCode: string
  /** After the country, e.g. "/store"; "" for the homepage */
  path: string
  /** A photo's address; ours when empty */
  image?: { url: string; alt: string } | null
  /** The title is complete: don't add the shop's name */
  absoluteTitle?: boolean
}

/** Title, description, canonical address and share preview for one public page. */
export function pageMetadata({ title, description, countryCode, path, image, absoluteTitle }: Page): Metadata {
  const url = `/${countryCode.toLowerCase()}${path}`
  const full = absoluteTitle ? title : `${title} · ${STORE_NAME}`
  const picture = image ?? SHARE_IMAGE
  return {
    title: { absolute: full },
    description,
    alternates: { canonical: url },
    openGraph: { title: full, description, url, siteName: STORE_NAME, locale: "en_IN", images: [picture] },
    twitter: { card: "summary_large_image", title: full, description, images: [{ url: picture.url, alt: picture.alt }] },
  }
}

/** `export const generateMetadata = metadataFor({ … })` for pages whose text never changes. */
export const metadataFor =
  (page: Pick<Page, "title" | "description" | "path">) =>
  async ({ params }: { params: Promise<{ countryCode: string }> }) =>
    pageMetadata({ ...page, countryCode: (await params).countryCode })
