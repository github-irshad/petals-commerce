import { RequestProductForm } from "@modules/catalogue/request-form"

export const metadata = { title: "Request a product", robots: { index: false } }

/** Request a product (board #95), reached from search when nothing matched. */
export default async function RequestProductPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams
  const query = typeof q === "string" ? q.slice(0, 120) : ""
  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-6 px-4 py-12 sm:px-8 lg:py-16">
      <div className="flex flex-col gap-2">
        <p className="text-label uppercase text-ink-muted">Request a product</p>
        <h1 className="font-display text-display-l-phone sm:text-display-l">Can&apos;t find it? Tell Mike.</h1>
        <p className="text-body text-ink-muted">Mike reads every request and uses them to choose which brands and products to look at next.</p>
      </div>
      <RequestProductForm initialQuery={query} />
    </div>
  )
}
