/** Seller Centre sections (design canvas, Seller Centre: side nav and phone tab bar). */
export type SellerSection = { key: string; label: string; short?: string; href: string; icon: string; built: boolean }

const I = {
  home: "M3 11l9-7 9 7v9h-6v-6H9v6H3z",
  orders: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  products: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  returns: "M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4",
  payouts: "M3 6h18v12H3zM3 10h18M7 15h3",
  health: "M3 12h4l3-7 4 14 3-7h4",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17v.3",
  more: "M5 12h.01M12 12h.01M19 12h.01",
}

export const SELLER_SECTIONS: SellerSection[] = [
  { key: "dashboard", label: "Dashboard", short: "Home", href: "/seller/dashboard", icon: I.home, built: true },
  { key: "orders", label: "Orders", href: "/seller/orders", icon: I.orders, built: false },
  { key: "products", label: "Products", href: "/seller/products", icon: I.products, built: false },
  { key: "returns", label: "Returns", href: "/seller/returns", icon: I.returns, built: false },
  { key: "payouts", label: "Payouts and tax", href: "/seller/payouts", icon: I.payouts, built: false },
  { key: "performance", label: "Performance", href: "/seller/performance", icon: I.health, built: false },
  { key: "settings", label: "Settings", href: "/seller/settings", icon: I.settings, built: false },
  { key: "help", label: "Seller help", href: "/seller/help", icon: I.help, built: false },
]

/** Phone and tablet: four main sections, the rest under "More". */
export const TAB_KEYS = ["dashboard", "orders", "products", "returns"]
export const MORE = { key: "more", label: "More", href: "/seller/more", icon: I.more }

/** Section key for a path like /in/seller/payouts. */
export function sectionFor(pathname: string): string {
  const key = pathname.split("/seller/")[1]?.split("/")[0] ?? "dashboard"
  return SELLER_SECTIONS.some((s) => s.key === key) || key === "more" ? key : "dashboard"
}
