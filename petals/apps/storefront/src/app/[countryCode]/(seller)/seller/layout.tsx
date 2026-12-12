import { Metadata } from "next"

export const metadata: Metadata = {
  title: "Seller Centre · Selected by Mike",
  // Private, signed-in pages: keep them out of search.
  robots: { index: false, follow: false },
}

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return children
}
