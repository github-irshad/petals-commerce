import { z } from "@medusajs/framework/zod"
import { isoDate, todayInIndia } from "./delivery/india-date"

/*
 * Dispatch calendar (#116): when a package must leave the seller, from the
 * seller's working days, order cut-off, packing days and holidays, plus the
 * brand's platform holidays. Dates are India calendar dates (YYYY-MM-DD);
 * day arithmetic runs on UTC-midnight Dates so time zones never shift a day.
 *
 * Vacation is not a day off here: orders a seller already has must still
 * ship on time. It only hides their products and stops new orders.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/
export const IsoDate = z.string().regex(DATE, "Choose a date.").refine((v) => {
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && isoDate(d) === v
}, "Choose a real date.")

export const Holiday = z
  .object({ date: IsoDate, name: z.string().trim().min(1, "Name the holiday.").max(60).regex(/^[^<>]*$/, "Use plain text.") })
  .strict()
export type HolidayType = z.infer<typeof Holiday>

const holidays = (max: number) =>
  z
    .array(Holiday)
    .max(max, `Keep it to ${max} holidays.`)
    .refine((l) => new Set(l.map((h) => h.date)).size === l.length, "Each date can be listed once.")

/** Order cut-off times a seller can choose (India time). */
export const CUT_OFFS = ["12:00", "14:00", "16:00"] as const

/** `seller.dispatch_settings`. Days are 0 (Sunday) to 6 (Saturday). */
export const DispatchSettings = z
  .object({
    working_days: z
      .array(z.number().int().min(0).max(6))
      .min(1, "Choose at least one working day.")
      .max(7)
      .refine((d) => new Set(d).size === d.length, "Each day can be chosen once."),
    cut_off: z.enum(CUT_OFFS),
    packing_days: z.number().int().min(0).max(2),
    holidays: holidays(40),
  })
  .strict()
export type DispatchSettingsType = z.infer<typeof DispatchSettings>

/** `brand_config.dispatch_rules`: set by the admin, applies to every seller of the brand. */
export const DispatchRules = z
  .object({
    holidays: holidays(60),
    /** Working hours a seller has to accept a new order before it is cancelled (#113, lifecycles §2 timers). */
    accept_hours: z.number().int().min(1, "Give sellers at least 1 hour.").max(24, "Keep it to 24 working hours.").default(2),
  })
  .strict()
export type DispatchRulesType = z.infer<typeof DispatchRules>

export const DEFAULT_DISPATCH_RULES: DispatchRulesType = { holidays: [], accept_hours: 2 }
/** Until a seller saves their own settings. Packing days are then unknown (see `readyDays`). */
export const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5, 6]
export const DEFAULT_CUT_OFF = "14:00"
/** Working hours start here, India time: the accept window only runs between this and `CLOSES_AT`. */
export const OPENS_AT = "10:00"
/** Packages are handed over by the end of the working day, India time. */
export const CLOSES_AT = "18:00"
/** Days to dispatch when neither the product nor the seller says. */
export const DEFAULT_SHIPS_IN_DAYS = 3

export const parseDispatchSettings = (raw: unknown): DispatchSettingsType | null => {
  const r = DispatchSettings.safeParse(raw)
  return r.success ? r.data : null
}
export const parseDispatchRules = (raw: unknown): DispatchRulesType => {
  const r = DispatchRules.safeParse(raw)
  return r.success ? r.data : DEFAULT_DISPATCH_RULES
}

export type DispatchCalendar = {
  working_days: number[]
  cut_off: string
  /** The seller's own days off and the platform's, as dates. */
  days_off: Set<string>
  /** Platform holidays only: couriers don't move either. */
  courier_days_off: Set<string>
}

export function dispatchCalendar(settings: DispatchSettingsType | null, rules: Pick<DispatchRulesType, "holidays"> = DEFAULT_DISPATCH_RULES): DispatchCalendar {
  const platform = rules.holidays.map((h) => h.date)
  return {
    working_days: settings?.working_days ?? DEFAULT_WORKING_DAYS,
    cut_off: settings?.cut_off ?? DEFAULT_CUT_OFF,
    days_off: new Set([...platform, ...(settings?.holidays ?? []).map((h) => h.date)]),
    courier_days_off: new Set(platform),
  }
}

export const DEFAULT_CALENDAR = dispatchCalendar(null)

/** Working days to dispatch one item: the slower of the product's "ships in" and the seller's packing time. */
export function readyDays(productDays: number | null | undefined, settings: DispatchSettingsType | null): number {
  const known = [productDays, settings?.packing_days].filter((n): n is number => typeof n === "number")
  return known.length ? Math.max(...known) : DEFAULT_SHIPS_IN_DAYS
}

/** The instant of an India wall-clock time ("18:00") on a calendar day. */
export function istInstant(day: Date, time: string): Date {
  return new Date(`${isoDate(day)}T${time}:00+05:30`)
}

const step = (day: Date) => new Date(day.getTime() + 24 * 60 * 60 * 1000)

/** The day `n` days after `day`, counting only the days `counts` accepts. */
export function addCountedDays(day: Date, n: number, counts: (d: Date) => boolean): Date {
  let d = day
  for (let left = n; left > 0; ) {
    d = step(d)
    if (counts(d)) left--
  }
  return d
}

export const isWorkingDay = (cal: DispatchCalendar) => (d: Date) => cal.working_days.includes(d.getUTCDay()) && !cal.days_off.has(isoDate(d))
/** Couriers move Monday to Saturday, except on platform holidays. */
export const isCourierDay = (cal: DispatchCalendar) => (d: Date) => d.getUTCDay() !== 0 && !cal.courier_days_off.has(isoDate(d))

/**
 * The working day an order counts from: the day it was placed when that is a
 * working day and it came before the cut-off, otherwise the next working day.
 */
export function orderDay(placedAt: Date, cal: DispatchCalendar): Date {
  const today = todayInIndia(placedAt)
  const works = isWorkingDay(cal)
  if (works(today) && placedAt.getTime() < istInstant(today, cal.cut_off).getTime()) return today
  return addCountedDays(today, 1, works)
}

/** The calendar day a package must be dispatched on or before. */
export const dispatchDay = (placedAt: Date, days: number, cal: DispatchCalendar): Date => addCountedDays(orderDay(placedAt, cal), days, isWorkingDay(cal))

/** The dispatch deadline: the end of that working day. */
export const dispatchBy = (placedAt: Date, days: number, cal: DispatchCalendar): Date => istInstant(dispatchDay(placedAt, days, cal), CLOSES_AT)

/**
 * When a new order must be accepted (#113): `hours` working hours after
 * `from`. Only 10:00 to 18:00 on the seller's working days counts, so an
 * order placed at night or on a holiday waits for the next working morning.
 */
export function acceptBy(from: Date, hours: number, cal: DispatchCalendar): Date {
  const works = isWorkingDay(cal)
  let left = hours * 60 * 60 * 1000
  let day = todayInIndia(from)
  if (!works(day)) day = addCountedDays(day, 1, works)
  for (;;) {
    const start = Math.max(from.getTime(), istInstant(day, OPENS_AT).getTime())
    const open = Math.max(0, istInstant(day, CLOSES_AT).getTime() - start)
    if (open >= left) return new Date(start + left)
    left -= open
    day = addCountedDays(day, 1, works)
  }
}

export type Vacation = { status?: string | null; vacation_from?: string | null; vacation_until?: string | null }

/** Sellers in these states take no orders: their products are hidden (#129, #131). */
export const NOT_SELLING = ["paused", "suspended", "closed"]
/** `awayUntil` for a seller who isn't selling at all: no known date back. Pages say so instead of showing it. */
export const NO_DATE_BACK = "9999-12-31"

/** The date the seller is back, while they are away today (or NO_DATE_BACK while paused); otherwise null. `vacation_until` is the first day back. */
export function awayUntil(seller: Vacation | null | undefined, now: Date = new Date()): string | null {
  if (seller?.status && NOT_SELLING.includes(seller.status)) return NO_DATE_BACK
  const { vacation_from: from, vacation_until: until } = seller ?? {}
  if (!from || !until) return null
  const today = isoDate(todayInIndia(now))
  return from <= today && today < until ? until : null
}

/** POST /seller/v1/settings/dispatch: the whole form, saved together. */
export const SaveDispatchSettings = DispatchSettings.extend({
  vacation: z
    .object({ from: IsoDate, until: IsoDate })
    .strict()
    .refine((v) => v.until > v.from, { path: ["until"], message: "The date you're back must be after the first day away." })
    .refine((v) => v.until > isoDate(todayInIndia()), { path: ["until"], message: "The date you're back must be after today." })
    .nullable(),
}).strict()
export type SaveDispatchSettingsType = z.infer<typeof SaveDispatchSettings>
