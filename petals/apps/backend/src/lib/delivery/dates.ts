/*
 * Arrival dates in India time. Sellers dispatch and couriers deliver
 * Monday to Saturday; platform holidays come with the shipping rules screen
 * (Seller S3).
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000

/** Today's date in India, as a UTC-midnight Date (so day arithmetic ignores time zones). */
export function todayInIndia(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()))
}

/** The date `n` working days (Mon–Sat) after `from`. */
export function addWorkingDays(from: Date, n: number): Date {
  const d = new Date(from.getTime())
  let left = n
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1)
    if (d.getUTCDay() !== 0) left--
  }
  return d
}

export const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/** Earliest and latest arrival: dispatch within `shipsInDays`, then the zone's transit days. */
export function arrivalWindow(shipsInDays: number, transitMin: number, transitMax: number, now: Date = new Date()) {
  const dispatched = addWorkingDays(todayInIndia(now), shipsInDays)
  return { arrives_from: isoDate(addWorkingDays(dispatched, transitMin)), arrives_to: isoDate(addWorkingDays(dispatched, transitMax)) }
}
