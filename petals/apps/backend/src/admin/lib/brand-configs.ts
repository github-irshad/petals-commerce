import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { GrievanceOfficer } from "../../lib/brand-legal"

/** Brand settings for the admin screen (board #194), via /admin/v1/brand-configs. */
export type BrandConfig = {
  id: string
  handle: string
  name: string
  domain: string | null
  legal_name: string | null
  head_office_address: string | null
  branch_addresses: string[] | null
  theme_key: string
  return_window_days: number
  cod_enabled: boolean
  cod_rules?: { fee: number; max_order_total: number; max_open_orders?: number } | null
  max_shopper_sessions: number
  support_email: string | null
  support_phone: string | null
  support_whatsapp: string | null
  announcement: string | null
  homepage: Partial<Record<HomeKey, string>> | null
  grievance_officer: GrievanceOfficer | null
  shipping_rules?: DeliveryRules | null
  dispatch_rules?: { holidays: PlatformHoliday[]; accept_hours?: number } | null
  sales_channel?: { id: string; name: string } | null
  updated_at?: string
}

export type BrandConfigUpdate = Partial<
  Pick<BrandConfig, "name" | "domain" | "legal_name" | "head_office_address" | "branch_addresses" | "return_window_days" | "cod_enabled" | "cod_rules" | "max_shopper_sessions" | "announcement" | "homepage" | "support_email" | "support_phone" | "support_whatsapp" | "grievance_officer" | "shipping_rules" | "dispatch_rules">
>

/** No dispatch deadlines run on these days (#116). Date is YYYY-MM-DD. */
export type PlatformHoliday = { date: string; name: string }

/** Delivery charges and areas (#87, PRD §5 Delivery); the server checks them in full (lib/delivery/rules.ts). */
export const DELIVERY_ZONES = [
  ["local", "Local", "Same first 3 PIN digits (about the same city)"],
  ["regional", "Regional", "Same postal circle (about the same state)"],
  ["national", "National", "Rest of India"],
  ["special", "Special areas", "North-East, Jammu & Kashmir, Ladakh, Sikkim, Andaman & Nicobar, Lakshadweep"],
] as const
export type DeliveryZone = (typeof DELIVERY_ZONES)[number][0]
export type ZoneRate = { first_slab: number; extra_slab: number; transit_days_min: number; transit_days_max: number }
export type DeliveryRules = {
  provider: "manual"
  slab_g: number
  default_item_weight_g: number
  volumetric_divisor: number
  max_package_g: number
  fallback_origin_pincode: string
  zones: Record<DeliveryZone, ZoneRate>
  blocked_pincodes: string[]
  blocked_prefixes: string[]
  // Missing on rules saved before #117.
  cod_blocked_pincodes?: string[]
  cod_blocked_prefixes?: string[]
  avoid_couriers?: { pincode: string; courier: string }[]
}

/** Parcels sent back by PIN code, and couriers that refused the door, in the last `lookback_days` (#117). */
export type PincodeReport = {
  pincodes: { pincode: string; finished: number; returned: number; cod_finished: number; cod_returned: number; rto_rate: number; flagged: boolean }[]
  count: number
  limit: number
  offset: number
  couriers: { pincode: string; courier: string; refusals: number; avoided: boolean }[]
  rules: { lookback_days: number; min_finished: number; rto_rate: number; doorstep_refusals: number }
}

/** Homepage words and photos (#94). Empty = the shop's default copy. [key, label, max length] */
export const HOME_FIELDS = [
  ["hero_label", "Top section: small label", 40],
  ["hero_heading", "Top section: heading", 90],
  ["hero_text", "Top section: text", 300],
  ["hero_cta_label", "Top section: button text", 30],
  ["hero_cta_href", "Top section: button link (shop path, e.g. /store)", 120],
  ["hero_image_url", "Top section: photo link (https)", 500],
  ["picks_title", "Mike's picks: heading", 60],
  ["newest_title", "New in: heading", 60],
  ["meet_mike_heading", "Meet Mike: heading", 120],
  ["meet_mike_text", "Meet Mike: text", 500],
  ["meet_mike_image_url", "Meet Mike: photo link (https)", 500],
] as const
export type HomeKey = (typeof HOME_FIELDS)[number][0]

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = String(body?.message ?? "")
    throw new Error(/^Invalid request/i.test(msg) ? "Some values aren't in the right format. Check the highlighted fields." : msg || "Something went wrong. Please try again.")
  }
  return body as T
}

export const useBrandConfigs = () =>
  useQuery({ queryKey: ["sbm-brand-configs"], queryFn: () => call<{ brand_configs: BrandConfig[] }>("/admin/v1/brand-configs") })

export const useBrandConfig = (id: string) =>
  useQuery({ queryKey: ["sbm-brand-config", id], queryFn: () => call<{ brand_config: BrandConfig }>(`/admin/v1/brand-configs/${id}`) })

export const usePincodeReport = (id: string, offset: number) =>
  useQuery({ queryKey: ["sbm-pincodes", id, offset], queryFn: () => call<PincodeReport>(`/admin/v1/brand-configs/${id}/pincodes?limit=20&offset=${offset}`) })

export function useUpdateBrandConfig(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (update: BrandConfigUpdate) =>
      call<{ brand_config: BrandConfig }>(`/admin/v1/brand-configs/${id}`, { method: "POST", body: JSON.stringify(update) }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["sbm-brand-configs"] })
      client.invalidateQueries({ queryKey: ["sbm-brand-config", id] })
    },
  })
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+?[0-9 ()-]{6,20}$/
const DOMAIN = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/i

export type BrandForm = {
  name: string
  domain: string
  legal_name: string
  head_office_address: string
  // One address per line
  branch_addresses: string
  return_window_days: string
  cod_enabled: boolean
  cod_fee: string
  cod_max_order_total: string
  cod_max_open_orders: string
  max_shopper_sessions: string
  announcement: string
  support_email: string
  support_phone: string
  support_whatsapp: string
  officer_name: string
  officer_designation: string
  officer_email: string
  officer_phone: string
  officer_address: string
  homepage: Record<HomeKey, string>
}

export const toForm = (b: BrandConfig): BrandForm => ({
  name: b.name,
  domain: b.domain ?? "",
  legal_name: b.legal_name ?? "",
  head_office_address: b.head_office_address ?? "",
  branch_addresses: (b.branch_addresses ?? []).join("\n"),
  return_window_days: String(b.return_window_days),
  cod_enabled: b.cod_enabled,
  cod_fee: String(b.cod_rules?.fee ?? 49),
  cod_max_order_total: String(b.cod_rules?.max_order_total ?? 5000),
  cod_max_open_orders: String(b.cod_rules?.max_open_orders ?? 1),
  max_shopper_sessions: String(b.max_shopper_sessions ?? 5),
  announcement: b.announcement ?? "",
  support_email: b.support_email ?? "",
  support_phone: b.support_phone ?? "",
  support_whatsapp: b.support_whatsapp ?? "",
  officer_name: b.grievance_officer?.name ?? "",
  officer_designation: b.grievance_officer?.designation ?? "",
  officer_email: b.grievance_officer?.email ?? "",
  officer_phone: b.grievance_officer?.phone ?? "",
  officer_address: b.grievance_officer?.address ?? "",
  homepage: Object.fromEntries(HOME_FIELDS.map(([k]) => [k, b.homepage?.[k] ?? ""])) as Record<HomeKey, string>,
})

const branchList = (f: BrandForm) => f.branch_addresses.split("\n").map((l) => l.trim()).filter(Boolean)
const anyOfficer = (f: BrandForm) => [f.officer_name, f.officer_designation, f.officer_email, f.officer_phone, f.officer_address].some((v) => v.trim())

/** Same rules as the backend validator, with messages people can act on. */
export function validate(f: BrandForm): Record<string, string> {
  const e: Record<string, string> = {}
  if (!f.name.trim()) e.name = "Enter the brand name."
  if (f.name.trim().length > 120) e.name = "Keep it under 120 characters."
  if (f.domain.trim() && !DOMAIN.test(f.domain.trim())) e.domain = "Enter a domain like selectedbymike.in, without https://."
  for (const [k, max] of [["legal_name", 200], ["head_office_address", 500], ["officer_designation", 120]] as const) {
    if (f[k].trim().length > max) e[k] = `Keep it under ${max} characters.`
    else if (/[<>]/.test(f[k])) e[k] = "Use plain text."
  }
  const branches = branchList(f)
  if (branches.length > 20) e.branch_addresses = "Enter up to 20 branches."
  else if (branches.some((a) => a.length > 500)) e.branch_addresses = "Keep each address under 500 characters."
  else if (/[<>]/.test(f.branch_addresses)) e.branch_addresses = "Use plain text."
  const days = Number(f.return_window_days)
  if (!/^\d+$/.test(f.return_window_days.trim()) || days < 0 || days > 365) e.return_window_days = "Enter whole days from 0 to 365. 0 means no returns."
  const fee = Number(f.cod_fee)
  if (!/^\d+(\.\d{1,2})?$/.test(f.cod_fee.trim()) || fee > 1000) e.cod_fee = "Enter rupees from 0 to 1,000, e.g. 49."
  const devices = Number(f.max_shopper_sessions)
  if (!/^\d+$/.test(f.max_shopper_sessions.trim()) || devices < 1 || devices > 20) e.max_shopper_sessions = "Enter a whole number from 1 to 20."
  const limit = Number(f.cod_max_order_total)
  if (!/^\d+$/.test(f.cod_max_order_total.trim()) || limit > 1_000_000) e.cod_max_order_total = "Enter whole rupees, e.g. 5000."
  if (!/^\d+$/.test(f.cod_max_open_orders.trim()) || Number(f.cod_max_open_orders) > 20) e.cod_max_open_orders = "Enter a whole number from 0 to 20."
  if (f.announcement.trim().length > 120) e.announcement = "Keep it under 120 characters."
  if (/[<>]/.test(f.announcement)) e.announcement = "Use plain text."
  if (f.support_email.trim() && !EMAIL.test(f.support_email.trim())) e.support_email = "Enter an email like care@selectedbymike.in."
  if (f.support_phone.trim() && !PHONE.test(f.support_phone.trim())) e.support_phone = "Enter a phone number, e.g. +91 98470 12345."
  // Same rule as the backend: an Indian mobile, with or without +91. Empty hides the WhatsApp link (#93).
  if (f.support_whatsapp.trim() && !/^(\+91|91|0)?[6-9]\d{9}$/.test(f.support_whatsapp.replace(/[\s()-]/g, ""))) e.support_whatsapp = "Enter an Indian mobile number for WhatsApp, e.g. +91 98470 12345, or leave it empty."
  if (anyOfficer(f)) {
    if (f.officer_phone.trim() && !PHONE.test(f.officer_phone.trim())) e.officer_phone = "Enter a phone number, e.g. +91 98470 12345."
    if (!f.officer_name.trim()) e.officer_name = "Enter the grievance officer's name."
    if (!EMAIL.test(f.officer_email.trim())) e.officer_email = "Enter the grievance officer's email."
    if (!f.officer_address.trim()) e.officer_address = "Enter the postal address (legally required)."
    if (f.officer_address.trim().length > 500) e.officer_address = "Keep it under 500 characters."
  }
  for (const [k, , max] of HOME_FIELDS) {
    const v = f.homepage[k].trim()
    if (!v) continue
    if (v.length > max) e[`home_${k}`] = `Keep it under ${max} characters.`
    else if (/[<>]/.test(v)) e[`home_${k}`] = "Use plain text."
    else if (k === "hero_cta_href" && !/^\/[a-z0-9\-/?=&]*$/i.test(v)) e[`home_${k}`] = "Use a shop path such as /store or /categories/bags."
    else if (k.endsWith("_image_url") && !/^https:\/\/\S+$/.test(v)) e[`home_${k}`] = "Use an https link to the photo."
  }
  return e
}

export function toUpdate(f: BrandForm): BrandConfigUpdate {
  const branches = branchList(f)
  return {
    name: f.name.trim(),
    domain: f.domain.trim() || null,
    legal_name: f.legal_name.trim() || null,
    head_office_address: f.head_office_address.trim() || null,
    branch_addresses: branches.length ? branches : null,
    return_window_days: Number(f.return_window_days),
    cod_enabled: f.cod_enabled,
    max_shopper_sessions: Number(f.max_shopper_sessions),
    cod_rules: { fee: Number(f.cod_fee), max_order_total: Number(f.cod_max_order_total), max_open_orders: Number(f.cod_max_open_orders) },
    announcement: f.announcement.trim() || null,
    homepage: (() => {
      const h = Object.fromEntries(HOME_FIELDS.map(([k]) => [k, f.homepage[k].trim()]).filter(([, v]) => v))
      return Object.keys(h).length ? h : null
    })(),
    support_email: f.support_email.trim() || null,
    support_phone: f.support_phone.trim() || null,
    support_whatsapp: f.support_whatsapp.trim() || null,
    grievance_officer: anyOfficer(f)
      ? {
          name: f.officer_name.trim(),
          designation: f.officer_designation.trim() || null,
          email: f.officer_email.trim(),
          phone: f.officer_phone.trim() || null,
          address: f.officer_address.trim(),
        }
      : null,
  }
}
