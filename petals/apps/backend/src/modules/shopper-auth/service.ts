import { InjectManager, InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import PhoneOtp from "./models/phone-otp"
import ShopperEmailCode from "./models/shopper-email-code"
import ShopperSession from "./models/shopper-session"

export type NewSession = { id: string; auth_identity_id: string; customer_id: string; device: string; signed_in_at: Date; last_seen_at: Date; expires_at: Date }

class ShopperAuthModuleService extends MedusaService({ PhoneOtp, ShopperEmailCode, ShopperSession }) {
  /**
   * Records a sign-in and ends the login's oldest ones beyond `cap` (#206),
   * in one transaction and one sign-in at a time per login, so parallel
   * sign-ins can't get past the cap.
   */
  @InjectManager()
  async startSession(session: NewSession, cap: number, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<void> {
    await this.startSession_(session, cap, ctx)
  }

  @InjectTransactionManager()
  protected async startSession_(session: NewSession, cap: number, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<void> {
    const em = ctx.transactionManager!
    await em.execute("select pg_advisory_xact_lock(hashtext(?))", [`sbm-shopper-session:${session.auth_identity_id}`], "all")
    await this.createShopperSessions(session, ctx)
    await em.execute(
      `delete from shopper_session where auth_identity_id = ? and (expires_at <= now() or id in (
         select id from shopper_session where auth_identity_id = ? and expires_at > now() and id <> ?
         order by signed_in_at desc, id desc offset ?))`,
      [session.auth_identity_id, session.auth_identity_id, session.id, Math.max(0, cap - 1)],
      "all"
    )
  }

  /** Ends one session of this login, or all of them except `keep`. Returns how many ended. */
  @InjectManager()
  async endSessions(authIdentityId: string, which: { id: string } | { keep?: string | null }, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    const one = "id" in which
    const rows = (await ctx.manager!.getConnection().execute(
      `delete from shopper_session where auth_identity_id = ? and id ${one ? "=" : "<>"} ? returning id`,
      [authIdentityId, one ? which.id : (which.keep ?? "")],
      "all"
    )) as unknown[]
    return rows.length
  }

  @InjectManager()
  async purgeExpiredSessions(@MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    const rows = (await ctx.manager!.getConnection().execute("delete from shopper_session where expires_at <= now() returning id", [], "all")) as unknown[]
    return rows.length
  }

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
