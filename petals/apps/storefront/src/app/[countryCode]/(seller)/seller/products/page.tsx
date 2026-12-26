import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, EmptyState, ErrorState, SessionExpiredState } from "@modules/ui"
import { getSellerProducts, PAGE_SIZE, STATUSES, type ListingStatus } from "@lib/seller/products"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { getSellerHelp } from "@lib/seller/help"
import { PageFaqs } from "@modules/seller/components/help"
import { ProductCards, ProductSearch, ProductsTable, ProductTabs } from "@modules/seller/components/products-table"
import { SavedNote } from "@modules/seller/components/saved-note"

export const metadata = { title: "Products · Seller Centre" }

type Search = { status?: string; q?: string; page?: string }

export default async function SellerProductsPage({ params, searchParams }: { params: Promise<{ countryCode: string }>; searchParams: Promise<Search> }) {
  const { countryCode } = await params
  const sp = await searchParams
  const status = STATUSES.includes(sp.status as ListingStatus) ? (sp.status as ListingStatus) : undefined
  const q = (sp.q ?? "").trim().slice(0, 80) || undefined
  const page = Math.max(1, Math.min(500, Number.parseInt(sp.page ?? "1", 10) || 1))
  const [r, help] = await Promise.all([getSellerProducts({ status, q, page }), getSellerHelp("products")])

  const link = (p: number) => {
    const qs = new URLSearchParams()
    if (status) qs.set("status", status)
    if (q) qs.set("q", q)
    if (p > 1) qs.set("page", String(p))
    return `/seller/products${qs.size ? `?${qs}` : ""}`
  }

  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-display-l-phone sm:text-display-l">Products</h1>
            <p className="text-body-s text-ink-muted">A listing goes live only after Mike approves it.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <LocalizedClientLink href="/seller/products/import" className={buttonClasses("outline")}>
              Bulk upload
            </LocalizedClientLink>
            <LocalizedClientLink href="/seller/products/new" className={buttonClasses("primary")}>
              + Add product
            </LocalizedClientLink>
          </div>
        </div>

        <SavedNote />
        {r.state === "expired" ? (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        ) : r.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}${link(page)}` }}>{r.message}</ErrorState>
        ) : (
          <>
            <ProductTabs tabs={r.data.tabs} current={status} q={q} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <ProductSearch initial={q ?? ""} status={status} />
              <p className="min-w-0 flex-[1_1_260px] text-[12px] leading-[18px] text-ink-muted">
                Change stock and price right here; press Enter or click away to save. A price change of more than 30% on a live product goes back to Mike for review. &quot;You get&quot; is for one item sold on its own, after our commission, the fixed fee and GST on them, before TCS.
              </p>
            </div>

            {r.data.products.length === 0 ? (
              q ? (
                <EmptyState label="0 results" title={`No products match "${q}"`} primary={{ label: "Clear search", href: `/${countryCode}/seller/products${status ? `?status=${status}` : ""}` }}>
                  Try part of the name or the SKU.
                </EmptyState>
              ) : (
                <EmptyState
                  label="Products"
                  title={status ? "Nothing here right now" : "No products yet"}
                  primary={status ? { label: "See all products", href: `/${countryCode}/seller/products` } : { label: "Add your first product", href: `/${countryCode}/seller/products/new` }}
                >
                  {status ? "Products move between these tabs as Mike reviews them." : "Add a product and send it to Mike. It goes live once he approves it."}
                </EmptyState>
              )
            ) : (
              <>
                <ProductsTable products={r.data.products} />
                <ProductCards products={r.data.products} />
                {r.data.count > PAGE_SIZE && (
                  <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-body-s">
                    {page > 1 ? (
                      <LocalizedClientLink href={link(page - 1)} className="min-h-11 content-center underline underline-offset-2">
                        Previous
                      </LocalizedClientLink>
                    ) : (
                      <span />
                    )}
                    <span className="text-ink-muted">
                      Page {page} of {Math.ceil(r.data.count / PAGE_SIZE)}
                    </span>
                    {page * PAGE_SIZE < r.data.count ? (
                      <LocalizedClientLink href={link(page + 1)} className="min-h-11 content-center underline underline-offset-2">
                        Next
                      </LocalizedClientLink>
                    ) : (
                      <span />
                    )}
                  </nav>
                )}
              </>
            )}
          </>
        )}
      </div>
      <PageFaqs faqs={help.faqs} />
    </SellerAppGate>
  )
}
