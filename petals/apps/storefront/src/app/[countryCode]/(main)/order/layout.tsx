import type { Metadata } from "next"

/** Order pages are personal; some addresses carry a one-time token. */
export const metadata: Metadata = { title: "Your order", robots: { index: false, follow: false }, referrer: "no-referrer" }

export default function OrderLayout({ children }: { children: React.ReactNode }) {
  return children
}
