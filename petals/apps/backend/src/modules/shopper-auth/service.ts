import { InjectManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import PhoneOtp from "./models/phone-otp"
import ShopperEmailCode from "./models/shopper-email-code"

class ShopperAuthModuleService extends MedusaService({ PhoneOtp, ShopperEmailCode }) {
  /**
   * Claims the right to send a new code in one statement: only when the
   * resend timer has passed, the number isn't locked and the hourly cap
   * isn't reached. Stores the new code hash at the same time, so parallel
   * requests can't each send one. Returns null when not allowed.
   */
  @InjectManager()
  async claimSend(
    phone: string,
    codeHash: string,
    opts: { ttlMs: number; resendAfterMs: number; maxPerHour: number },
    @MedusaContext() ctx: Context<EntityManager> = {}
  ): Promise<{ id: string } | null> {
    const rows = (await ctx.manager!.getConnection().execute(
      `update phone_otp set
         code_hash = ?, expires_at = now() + (? * interval '1 millisecond'), attempts = 0,
         last_sent_at = now(),
         sends_in_window = case when window_started_at > now() - interval '1 hour' then sends_in_window + 1 else 1 end,
         window_started_at = case when window_started_at > now() - interval '1 hour' then window_started_at else now() end,
         signup_ticket_hash = null, signup_ticket_expires_at = null, updated_at = now()
       where phone = ? and deleted_at is null
         and (locked_until is null or locked_until < now())
         and (last_sent_at is null or last_sent_at < now() - (? * interval '1 millisecond'))
         and (window_started_at is null or window_started_at <= now() - interval '1 hour' or sends_in_window < ?)
       returning id`,
      [codeHash, opts.ttlMs, phone, opts.resendAfterMs, opts.maxPerHour],
      "all"
    )) as { id: string }[]
    return rows[0] ?? null
  }

  /**
   * Counts one attempt in a single statement, before the code is compared,
   * so parallel guesses can't get past the limit. Returns the stored hash
   * and the new attempt count, or null when there is no live code (none
   * sent, expired, used, locked, or out of attempts).
   */
  @InjectManager()
  async takeAttempt(phone: string, maxAttempts: number, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<{ id: string; code_hash: string; attempts: number } | null> {
    const rows = (await ctx.manager!.getConnection().execute(
      `update phone_otp set attempts = attempts + 1, updated_at = now()
       where phone = ? and deleted_at is null and code_hash is not null and expires_at > now()
         and attempts < ? and (locked_until is null or locked_until < now())
       returning id, code_hash, attempts`,
      [phone, maxAttempts],
      "all"
    )) as { id: string; code_hash: string; attempts: number }[]
    return rows[0] ?? null
  }
}

export default ShopperAuthModuleService
