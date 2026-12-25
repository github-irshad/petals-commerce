const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000

/** Today's date in India, as a UTC-midnight Date (so day arithmetic ignores time zones). */
export function todayInIndia(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()))
}

export const isoDate = (d: Date) => d.toISOString().slice(0, 10)
