import { MedusaError } from "@medusajs/framework/utils"
import { counterStore, type CounterStore } from "../counter-store"

/*
 * Extra sign-in code limits (board #36), on top of the per-number ones kept
 * in the phone_otp row (30-second resend timer, 5 codes an hour, 3 wrong
 * codes then a 15-minute lock):
 * - codes per number per day (OTP_MAX_SENDS_PER_NUMBER_PER_DAY, default 10), so one number can't be sent texts all day.
 *   This also bounds guessing: at most 10 codes × 3 tries = 30 a day;
 * - codes for all numbers per hour, a spend cap so rotating numbers and
 *   IPs can't run up the SMS bill (OTP_MAX_SENDS_PER_HOUR). Past it, numbers
 *   that already have an account still get codes, so existing shoppers can
 *   sign in; new numbers go through the same steps and reply (timer, counts,
 *   stored code) but no text is sent, so the pause can't be used to find
 *   out who has an account.
 * Counters are shared through Valkey (counter-store); if its memory
 * fallback is full it refuses (fails closed).
 */
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const ALL = "otp:send-all"

type Logger = { error: (message: string) => void }

export function otpLimits({
  store = counterStore("refuse"),
  maxSendsPerDay = Number(process.env.OTP_MAX_SENDS_PER_NUMBER_PER_DAY) || 10,
  maxSendsPerHourAll = Number(process.env.OTP_MAX_SENDS_PER_HOUR) || 300,
}: { store?: CounterStore; maxSendsPerDay?: number; maxSendsPerHourAll?: number } = {}) {
  return {
    /**
     * Counts one code before it's sent. Throws when the number's daily cap
     * is reached. `deliver` is false during the hourly pause for a number
     * with no account: the caller does everything as usual but doesn't text.
     * `giveBack` returns both counts (no code was stored); `giveBackSpend`
     * returns only the hourly total (a code was stored but not delivered).
     */
    async beforeSend(
      phone: string,
      logger: Logger,
      opts: { hasAccount?: boolean } = {}
    ): Promise<{ deliver: boolean; giveBack: () => Promise<void>; giveBackSpend: () => Promise<void> }> {
      const all = await store.hit(ALL, HOUR)
      const paused = all.count > maxSendsPerHourAll
      // Once per hour window, so the alert isn't flooded.
      if (all.count === maxSendsPerHourAll + 1) {
        logger.error(`Sign-in codes paused for new numbers: more than ${maxSendsPerHourAll} sent in the last hour (OTP_MAX_SENDS_PER_HOUR). Check for SMS abuse.`)
      }
      const day = `otp:send-day:${phone}`
      if ((await store.hit(day, DAY)).count > maxSendsPerDay) {
        await Promise.all([store.undo(day), store.undo(ALL)])
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Too many codes for this number today. Please try again tomorrow.")
      }
      return {
        // While paused the total stays over until the hour is up.
        deliver: !paused || !!opts.hasAccount,
        giveBack: async () => {
          await Promise.all([store.undo(day), store.undo(ALL)])
        },
        giveBackSpend: async () => {
          await store.undo(ALL)
        },
      }
    },
  }
}
