import { addCountedDays, DEFAULT_CALENDAR, dispatchDay, isCourierDay, type DispatchCalendar } from "../dispatch"
import { isoDate } from "./india-date"

export { isoDate, todayInIndia } from "./india-date"

/**
 * Earliest and latest arrival (#87, #116): dispatched within `days` working
 * days by the seller's calendar, then the zone's transit days (Monday to
 * Saturday, not on platform holidays).
 */
export function arrivalWindow(days: number, transitMin: number, transitMax: number, now: Date = new Date(), calendar: DispatchCalendar = DEFAULT_CALENDAR) {
  const dispatched = dispatchDay(now, days, calendar)
  const moves = isCourierDay(calendar)
  return { arrives_from: isoDate(addCountedDays(dispatched, transitMin, moves)), arrives_to: isoDate(addCountedDays(dispatched, transitMax, moves)) }
}
