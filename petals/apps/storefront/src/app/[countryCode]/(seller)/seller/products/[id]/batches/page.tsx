import { EmptyState, ErrorState, NotFoundState, SessionExpiredState } from "@modules/ui"
import { getProductBatches } from "@lib/seller/batches"
import { BatchesView } from "@modules/seller/components/batches-view"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { getSellerHelp } from "@lib/seller/help"
import { PageFaqs } from "@modules/seller/components/help"

export const metadata = { title: "Stock by batch · Seller Centre" }

export default async function BatchesPage({ params }: { params: Promise<{ countryCode: string; id: string }> }) {
  const { countryCode, id } = await params
  const [r, help] = await Promise.all([getProductBatches(id), getSellerHelp("batches")])
  return (
    <SellerAppGate countryCode={countryCode}>
      {r.state === "ok" ? (
        r.data.tracks_batches ? (
          <BatchesView initial={r.data} />
        ) : (
          <EmptyState label="Stock by batch" title="This product's stock isn't counted by batch" primary={{ label: "Back to products", href: `/${countryCode}/seller/products` }}>
            Only skin and hair care are counted batch by batch. Change this product&apos;s stock in the products table.
          </EmptyState>
        )
      ) : r.state === "expired" ? (
        <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
      ) : r.state === "not-found" ? (
        <NotFoundState primary={{ label: "Back to products", href: `/${countryCode}/seller/products` }} />
      ) : (
        <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/products/${id}/batches` }}>{r.message}</ErrorState>
      )}
      <PageFaqs faqs={help.faqs} />
    </SellerAppGate>
  )
}
