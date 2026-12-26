import "server-only"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/settings/dispatch (docs/api/openapi.json, #116). */
export type Holiday = { date: string; name: string }
export type DispatchSettings = {
  dispatch: {
    saved: boolean
    working_days: number[]
    cut_off: string
    packing_days: number | null
    holidays: Holiday[]
    vacation: { from: string; until: string } | null
  }
  platform_holidays: Holiday[]
  default_days: number
  cut_offs: string[]
  can_edit: boolean
}

export async function getDispatchSettings(): Promise<{ state: "ok"; data: DispatchSettings } | { state: "expired" } | { state: "error"; message: string }> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const res = await backend<DispatchSettings>("/seller/v1/settings/dispatch", { token })
  if (res.ok) return { state: "ok", data: res.data }
  return res.status === 401 ? { state: "expired" } : { state: "error", message: res.message }
}
