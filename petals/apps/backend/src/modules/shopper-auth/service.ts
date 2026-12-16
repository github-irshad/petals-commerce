import { InjectManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import PhoneOtp from "./models/phone-otp"

class ShopperAuthModuleService extends MedusaService({ PhoneOtp }) {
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
