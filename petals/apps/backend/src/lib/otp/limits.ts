import { MedusaError } from "@medusajs/framework/utils"
import { counterStore, type CounterStore } from "../counter-store"

/*
 * Extra sign-in code limits (board #36), on top of the per-number ones kept
 * in the phone_otp row (30-second resend timer, 5 codes an hour, 3 wrong
 * codes then a 15-minute lock):
 * - codes per number per day, so one number can't be sent texts all day;
 * - codes for all numbers per hour, a spend cap so rotating numbers and
 *   IPs can't run up the SMS bill (OTP_MAX_SENDS_PER_HOUR);
 * - code checks per number per day, so lock-and-retry cycles can't add up
 *   to thousands of guesses.
 * Counters are shared through Valkey (counter-store); if its memory
 * fallback is full it refuses (fails closed).
 */
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const ALL = "otp:send-all"

type Logger = { error: (message: string) => void }

export function otpLimits({
  store = counterStore("refuse"),
  maxSendsPerDay = 10,
  maxSendsPerHourAll = Number(process.env.OTP_MAX_SENDS_PER_HOUR) || 300,
  maxVerifiesPerDay = 15,
}: { store?: CounterStore; maxSendsPerDay?: number; maxSendsPerHourAll?: number; maxVerifiesPerDay?: number } = {}) {
  return {
    /**
     * Counts one code before it's sent. Throws when a cap is reached.
     * Returns a function that gives the counts back if no code went out.
     */
    async beforeSend(phone: string, logger: Logger): Promise<() => Promise<void>> {
      const day = `otp:send-day:${phone}`
      if ((await store.hit(day, DAY)).count > maxSendsPerDay) {
        await store.undo(day)
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many codes for this number today. Please try again tomorrow.")
      }
      const all = await store.hit(ALL, HOUR)
      if (all.count > maxSendsPerHourAll) {
        // The number's own count is given back; the total stays over until the hour is up.
        await store.undo(day)
        // Once per hour window, so the alert isn't flooded.
        if (all.count === maxSendsPerHourAll + 1) {
          logger.error(`Sign-in codes paused: more than ${maxSendsPerHourAll} sent in the last hour (OTP_MAX_SENDS_PER_HOUR). Check for SMS abuse.`)
        }
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Sign-in codes are busy right now. Please try again in a few minutes.")
      }
      return async () => {
        await Promise.all([store.undo(day), store.undo(ALL)])
      }
    },

    /** Counts one code check for the number. Throws past the daily cap. */
    async beforeVerify(phone: string): Promise<void> {
      if ((await store.hit(`otp:verify-day:${phone}`, DAY)).count > maxVerifiesPerDay) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many tries for this number today. Please try again tomorrow.")
      }
    },

    /** A correct code: the number's checks start again. */
    async verified(phone: string): Promise<void> {
      await store.clear(`otp:verify-day:${phone}`)
    },
  }
}
