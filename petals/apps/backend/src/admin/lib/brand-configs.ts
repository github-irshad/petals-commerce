import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Brand settings for the admin screen (board #194), via /admin/v1/brand-configs. */
export type BrandConfig = {
  id: string
  handle: string
  name: string
  domain: string | null
  theme_key: string
  return_window_days: number
  cod_enabled: boolean
  support_email: string | null
  support_phone: string | null
  announcement: string | null
  grievance_officer: { name: string; email: string; address: string } | null
  sales_channel?: { id: string; name: string } | null
  updated_at?: string
}

export type BrandConfigUpdate = Partial<
  Pick<BrandConfig, "name" | "domain" | "return_window_days" | "cod_enabled" | "announcement" | "support_email" | "support_phone" | "grievance_officer">
>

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
  return_window_days: string
  cod_enabled: boolean
  announcement: string
  support_email: string
  support_phone: string
  officer_name: string
  officer_email: string
  officer_address: string
}

export const toForm = (b: BrandConfig): BrandForm => ({
  name: b.name,
  domain: b.domain ?? "",
  return_window_days: String(b.return_window_days),
  cod_enabled: b.cod_enabled,
  announcement: b.announcement ?? "",
  support_email: b.support_email ?? "",
  support_phone: b.support_phone ?? "",
  officer_name: b.grievance_officer?.name ?? "",
  officer_email: b.grievance_officer?.email ?? "",
  officer_address: b.grievance_officer?.address ?? "",
})

/** Same rules as the backend validator, with messages people can act on. */
export function validate(f: BrandForm): Record<string, string> {
  const e: Record<string, string> = {}
  if (!f.name.trim()) e.name = "Enter the brand name."
  if (f.name.trim().length > 120) e.name = "Keep it under 120 characters."
  if (f.domain.trim() && !DOMAIN.test(f.domain.trim())) e.domain = "Enter a domain like selectedbymike.in, without https://."
  const days = Number(f.return_window_days)
  if (!/^\d+$/.test(f.return_window_days.trim()) || days < 0 || days > 365) e.return_window_days = "Enter whole days from 0 to 365. 0 means no returns."
  if (f.announcement.trim().length > 120) e.announcement = "Keep it under 120 characters."
  if (/[<>]/.test(f.announcement)) e.announcement = "Use plain text."
  if (f.support_email.trim() && !EMAIL.test(f.support_email.trim())) e.support_email = "Enter an email like care@selectedbymike.in."
  if (f.support_phone.trim() && !PHONE.test(f.support_phone.trim())) e.support_phone = "Enter a phone number, e.g. +91 98470 12345."
  const anyOfficer = f.officer_name.trim() || f.officer_email.trim() || f.officer_address.trim()
  if (anyOfficer) {
    if (!f.officer_name.trim()) e.officer_name = "Enter the grievance officer's name."
    if (!EMAIL.test(f.officer_email.trim())) e.officer_email = "Enter the grievance officer's email."
    if (!f.officer_address.trim()) e.officer_address = "Enter the postal address (legally required)."
    if (f.officer_address.trim().length > 500) e.officer_address = "Keep it under 500 characters."
  }
  return e
}

export function toUpdate(f: BrandForm): BrandConfigUpdate {
  const anyOfficer = f.officer_name.trim() || f.officer_email.trim() || f.officer_address.trim()
  return {
    name: f.name.trim(),
    domain: f.domain.trim() || null,
    return_window_days: Number(f.return_window_days),
    cod_enabled: f.cod_enabled,
    announcement: f.announcement.trim() || null,
    support_email: f.support_email.trim() || null,
    support_phone: f.support_phone.trim() || null,
    grievance_officer: anyOfficer
      ? { name: f.officer_name.trim(), email: f.officer_email.trim(), address: f.officer_address.trim() }
      : null,
  }
}
