"use server"

import { revalidateTag } from "next/cache"
import type { ActionResult } from "./types"
import { backend, getSellerToken } from "./session"

export type DispatchInput = {
  working_days: number[]
  cut_off: string
  packing_days: number | null
  holidays: { date: string; name: string }[]
  vacation: { from: string; until: string } | null
}

/** Saves working days, cut-off, packing time, holidays and vacation (#116). The backend checks everything again. */
export async function saveDispatchSettings(input: DispatchInput): Promise<ActionResult> {
  const errors: Record<string, string> = {}
  if (!input.working_days.length) errors.working_days = "Choose at least one working day."
  if (input.packing_days === null) errors.packing_days = "Choose how long you need to pack."
  if (input.vacation) {
    if (!input.vacation.from) errors.vacation_from = "Choose your first day away."
    if (!input.vacation.until) errors.vacation_until = "Choose the date you're back."
    else if (input.vacation.from && input.vacation.until <= input.vacation.from) errors.vacation_until = "The date you're back must be after your first day away."
  }
  if (Object.keys(errors).length) return { ok: false, errors }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true }
  const res = await backend("/seller/v1/settings/dispatch", {
    token,
    body: {
      working_days: input.working_days,
      cut_off: input.cut_off,
      packing_days: input.packing_days,
      holidays: input.holidays.map(({ date, name }) => ({ date, name })),
      vacation: input.vacation ? { from: input.vacation.from, until: input.vacation.until } : null,
    },
  })
  if (!res.ok) return { ok: false, sessionExpired: res.status === 401, message: res.message }
  // Vacation hides or shows products in the shop straight away.
  revalidateTag("products", { expire: 0 })
  return { ok: true }
}
