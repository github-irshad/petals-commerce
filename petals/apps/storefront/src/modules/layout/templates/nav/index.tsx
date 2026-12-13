import Image from "next/image"
import { Suspense } from "react"
import { listCategories } from "@lib/data/categories"
import { announcementText, getBrandConfig } from "@lib/data/brand-config"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import BagLink from "@modules/layout/components/bag-link"
import ShopMenu, { type NavLink } from "@modules/layout/components/shop-menu"
import { Icon, IconName } from "@modules/ui"

/*
 * Shop header (board #142, design canvas "Home"): announcement bar on the
 * band, then a sticky header. From 1024 px: categories, wordmark and
 * search/account/wishlist/bag. Below: menu, wordmark, search and bag.
 * Categories come from the catalogue, never a fixed list: the header shows
 * the ones marked with metadata nav_rank / nav_label (editable in the admin).
 */

function IconLink({ href, label, icon }: { href: string; label: string; icon: IconName }) {
  return (
    <LocalizedClientLink href={href} aria-label={label} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
      <Icon name={icon} size={22} />
    </LocalizedClientLink>
  )
}

const Bag = () => (
  <Suspense fallback={<IconLink href="/cart" label="Bag" icon="bag" />}>
    <BagLink />
  </Suspense>
)

export default async function Nav() {
  const [brand, categories] = await Promise.all([
    getBrandConfig(),
    listCategories({ fields: "id,name,handle,rank,parent_category_id,metadata", parent_category_id: "null" }).catch(() => []),
  ])
  const top = (categories ?? []).filter((c) => !c.parent_category_id).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
  // Categories the admin marked for the header, else the first six.
  const marked = top
    .filter((c) => typeof c.metadata?.nav_rank === "number")
    .sort((a, b) => Number(a.metadata!.nav_rank) - Number(b.metadata!.nav_rank))
  const header: NavLink[] = (marked.length ? marked : top.slice(0, 6)).map((c) => ({
    label: typeof c.metadata?.nav_label === "string" && c.metadata.nav_label.trim() ? c.metadata.nav_label.trim() : c.name,
    href: `/categories/${c.handle}`,
  }))
  // The phone menu lists every category.
  const links: NavLink[] = top.map((c) => ({ label: c.name, href: `/categories/${c.handle}` }))

  return (
    <>
      <p className="bg-band px-4 py-2.5 text-center text-label uppercase text-band-ink">{announcementText(brand)}</p>
      <div className="sticky inset-x-0 top-0 z-50">
        <header className="relative border-b border-line bg-surface-100">
          {/* 1024–1365 px: wordmark left, categories centred. From 1366 px: categories left, wordmark centred (design canvas). */}
          <div className="mx-auto hidden max-w-[1440px] items-center justify-between gap-6 px-8 py-[18px] lg:flex xl:px-12">
            <nav aria-label="Main" className="order-2 flex min-w-0 flex-auto flex-nowrap justify-center gap-x-5 min-[1366px]:order-1 min-[1366px]:flex-1 min-[1366px]:basis-0 min-[1366px]:justify-start min-[1366px]:gap-x-6">
              {header.map((l) => (
                <LocalizedClientLink key={l.href} href={l.href} className="whitespace-nowrap py-1.5 text-label uppercase text-ink underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                  {l.label}
                </LocalizedClientLink>
              ))}
            </nav>
            <LocalizedClientLink href="/" aria-label="Selected by Mike, home" className="order-1 shrink-0 min-[1366px]:order-2" data-testid="nav-store-link">
              <Image src="/brand/sbm-wordmark-horizontal-ink.svg" alt="" width={204} height={34} priority className="h-[34px] w-auto" />
            </LocalizedClientLink>
            <div className="order-3 flex justify-end gap-1 min-[1366px]:flex-1 min-[1366px]:basis-0">
              <IconLink href="/search" label="Search" icon="search" />
              <IconLink href="/account" label="Account" icon="user" />
              <IconLink href="/wishlist" label="Wishlist" icon="heart" />
              <Bag />
            </div>
          </div>
          {/* Phones and tablets */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-2.5 sm:px-8 lg:hidden">
            <div className="flex items-center">
              <ShopMenu links={links} />
            </div>
            <LocalizedClientLink href="/" aria-label="Selected by Mike, home" data-testid="nav-store-link-compact">
              <Image src="/brand/sbm-wordmark-horizontal-ink.svg" alt="" width={180} height={30} priority className="h-6 w-auto sm:h-[30px]" />
            </LocalizedClientLink>
            <div className="-mr-2.5 flex justify-end">
              <IconLink href="/search" label="Search" icon="search" />
              <Bag />
            </div>
          </div>
        </header>
      </div>
    </>
  )
}
