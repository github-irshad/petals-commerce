import "server-only"
import { sdk } from "@lib/config"

/** Public brand settings (GET /store/v1/brand-config): name, return window, support and grievance contacts, announcement. */
export type BrandConfig = {
  id: string
  handle: string
  name: string
  domain: string | null
  // Who runs the shop (EC-282); null until entered in admin
  legal_name?: string | null
  head_office_address?: string | null
  branch_addresses?: string[] | null
  return_window_days: number
  cod_enabled: boolean
  announcement: string | null
  // Homepage words and photos edited in admin (#94); missing keys use the default copy
  homepage: Partial<Record<"hero_label" | "hero_heading" | "hero_text" | "hero_cta_label" | "hero_cta_href" | "hero_image_url" | "picks_title" | "newest_title" | "meet_mike_heading" | "meet_mike_text" | "meet_mike_image_url", string>> | null
  support_email: string | null
  support_phone: string | null
  // WhatsApp chat (#93), +91 and 10 digits; null hides the link
  support_whatsapp?: string | null
  // designation and phone are missing on settings saved before EC-282
  grievance_officer: { name: string; email: string; address: string; designation?: string | null; phone?: string | null } | null
}

/** What comes off a refund in each case for an order placed now (#267), in the shopper's words. */
export type RefundCase = "return_seller_fault" | "return_fit" | "return_changed_mind" | "refused_prepaid" | "not_reached_prepaid" | "courier_failed" | "refused_cod"
export type RefundTerms = Partial<Record<RefundCase, string>>

const fetchBrand = () =>
  sdk.client.fetch<{ brand_config: BrandConfig; refund_terms?: RefundTerms }>("/store/v1/brand-config", {
    next: { revalidate: 300, tags: ["brand-config"] },
    cache: "force-cache",
  })

/** Null when they can't be read: nothing is guessed. */
export async function getRefundTerms(): Promise<RefundTerms | null> {
  try {
    return (await fetchBrand()).refund_terms ?? null
  } catch {
    return null
  }
}

export async function getBrandConfig(): Promise<BrandConfig | null> {
  try {
    return (await fetchBrand()).brand_config
  } catch {
    // The header and footer still render with safe defaults.
    return null
  }
}

/** The announcement bar's text: the admin's own line, or the return window. */
export function announcementText(b: BrandConfig | null) {
  if (b?.announcement?.trim()) return b.announcement.trim()
  const days = b?.return_window_days
  return days ? `Hand-picked by Mike · ${days}-day returns` : "Hand-picked by Mike"
}
