/** A refund can fail at the provider a week after it was accepted; the money is then back on a payment that has no order. */
export const LONG_LOOKBACK_DAYS = 10

/**
 * How many days back a payment check reads the provider's payments (EC-298):
 * `short` on most runs, 3 days on the first run of the hour, and 10 days on
 * the first run after 21:00 UTC (02:30 in India), when the shop is quiet.
 */
export function lookbackDays(now: Date, everyMinutes: number, short: number): number {
  if (now.getUTCMinutes() >= everyMinutes) return short
  return now.getUTCHours() === 21 ? LONG_LOOKBACK_DAYS : 3
}
