import Image from "next/image"
import { getBrandConfig } from "@lib/data/brand-config"
import { categoryHref, listShopCategories } from "@lib/data/shop"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

/*
 * Shop footer (board #142, design canvas "Home"): wordmark and promise,
 * link columns, and the contacts the Consumer Protection (E-Commerce) Rules
 * require: customer care, the grievance officer and who runs the shop
 * (EC-282), from brand settings.
 */

/** `under` is the main category a sub-category link belongs to. */
type Col = { title: string; links: { label: string; href: string; under?: string }[] }

export default async function Footer() {
  const [brand, categories] = await Promise.all([getBrandConfig(), listShopCategories()])
  // Also the categories switched off for the menus (EC-339). "All products" keeps the column useful with few categories, or none.
  const shop: Col["links"] = [{ label: "All products", href: "/store" }, ...categories.filter((c) => !c.shared).flatMap((c) => [
      { label: c.name, href: `/categories/${c.handle}` },
      ...c.children.map((s) => ({ label: s.name, href: categoryHref(s), under: c.name })),
    ])]
  const cols: Col[] = [
    { title: "Shop", links: shop },
    {
      title: "Help",
      links: [
        { label: "Help centre", href: "/help" },
        { label: "Track order", href: "/account/orders" },
        { label: "Returns", href: "/returns" },
        { label: "Shipping", href: "/shipping" },
        { label: "Contact", href: "/contact" },
        { label: "Grievances", href: "/help/grievance" },
      ],
    },
    {
      title: "Sell",
      links: [
        { label: "Sell with us", href: "/seller/join" },
        { label: "Seller sign in", href: "/seller/login" },
      ],
    },
    {
      title: "Legal",
      links: [
        { label: "Terms", href: "/terms" },
        { label: "Privacy", href: "/privacy" },
      ],
    },
  ]
  const g = brand?.grievance_officer
  const business = brand?.legal_name || brand?.head_office_address
  const year = new Date().getFullYear()

  return (
    <footer className="border-t border-line bg-surface-200">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-10 px-4 py-12 sm:px-8 lg:px-12 lg:py-16">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-[1.6fr_repeat(4,minmax(0,1fr))]">
          <div className="flex flex-col gap-4 sm:col-span-2 lg:col-span-1">
            <Image
              src="/brand/sbm-wordmark-horizontal-ink.svg"
              alt="Selected by Mike"
              width={168}
              height={28}
              className="h-7 w-auto self-start"
            />
            <p className="max-w-[320px] text-body-s text-ink-muted">
              The best products from brands we trust, each one hand-picked by
              Mike. Sold and shipped by verified sellers.
            </p>
          </div>
          {cols.map((c) => (
            <nav
              key={c.title}
              aria-label={c.title}
              className="flex flex-col gap-2.5"
            >
              <p className="mb-1 text-label uppercase">{c.title}</p>
              {c.links.map((l) => (
                <LocalizedClientLink
                  key={l.href}
                  href={l.href}
                  aria-label={l.under ? `${l.under}: ${l.label}` : undefined}
                  className={`${l.under ? "pl-3 " : ""}text-body-s text-ink-muted underline-offset-2 hover:text-ink hover:underline`}
                >
                  {l.label}
                </LocalizedClientLink>
              ))}
            </nav>
          ))}
        </div>

        {(brand?.support_email || brand?.support_phone || g || business) && (
          <div className="grid gap-6 border-t border-line pt-6 text-[12px] leading-[18px] text-ink-muted sm:grid-cols-2 lg:grid-cols-3">
            {(brand?.support_email || brand?.support_phone) && (
              <div>
                <p className="mb-1 text-label uppercase text-ink">
                  Customer care
                </p>
                {brand?.support_email && (
                  <a
                    href={`mailto:${brand.support_email}`}
                    className="block py-1 underline-offset-2 hover:underline"
                  >
                    {brand.support_email}
                  </a>
                )}
                {brand?.support_phone && (
                  <a
                    href={`tel:${brand.support_phone.replace(/\s/g, "")}`}
                    className="block py-1 underline-offset-2 hover:underline"
                  >
                    {brand.support_phone}
                  </a>
                )}
              </div>
            )}
            {g && (
              <div>
                <p className="mb-1 text-label uppercase text-ink">
                  Grievance officer
                </p>
                <p>{[g.name, g.designation].filter(Boolean).join(", ")}</p>
                <a
                  href={`mailto:${g.email}`}
                  className="block py-1 underline-offset-2 hover:underline"
                >
                  {g.email}
                </a>
                {g.phone && (
                  <a href={`tel:${g.phone.replace(/[^\d+]/g, "")}`} className="block py-1 underline-offset-2 hover:underline">
                    {g.phone}
                  </a>
                )}
                <p>{g.address}</p>
              </div>
            )}
            {business && (
              <div>
                <p className="mb-1 text-label uppercase text-ink">
                  Who runs this shop
                </p>
                {brand?.legal_name && <p>{brand.legal_name}</p>}
                {brand?.head_office_address && <p className="whitespace-pre-line">{brand.head_office_address}</p>}
                {!!brand?.branch_addresses?.length && (
                  <LocalizedClientLink href="/contact" className="block py-1 underline-offset-2 hover:underline">
                    Branch addresses
                  </LocalizedClientLink>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-between gap-3 border-t border-line pt-6 text-[12px] leading-[18px] text-ink-muted">
          <p>
            © {year} {brand?.name ?? "Selected by Mike"}, a Petals company
          </p>
          <p>UPI · Cards · Net banking</p>
        </div>
      </div>
    </footer>
  )
}
