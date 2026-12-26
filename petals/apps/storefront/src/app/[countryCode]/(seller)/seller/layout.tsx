import { Metadata } from "next"

export const metadata: Metadata = {
  // Pages below name themselves in full ("Orders · Seller Centre").
  title: { absolute: "Seller Centre · Selected by Mike", template: "%s" },
  // Private, signed-in pages: keep them out of search.
  robots: { index: false, follow: false },
}

// Never prerendered: each request's scripts carry its own nonce (#50, src/middleware.ts).
export const dynamic = "force-dynamic"

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return children
}
