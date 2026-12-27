import { InjectManager, InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import PackageAcceptance from "./models/package-acceptance"
import PackageCancellation from "./models/package-cancellation"
import PackageRefund from "./models/package-refund"
import RefusalCharge from "./models/refusal-charge"
import ReturnRequest from "./models/return-request"
import ReturnItem from "./models/return-item"
import ReturnPhoto from "./models/return-photo"

export type RefusalMove =
  | { status: "paid"; paid_order_group_id: string; paid_at: Date }
  | { status: "waived"; waived_by: string | null; note: string }
  | { status: "owed"; paid_order_group_id: null; paid_at: null }

class OrderCareModuleService extends MedusaService({ PackageAcceptance, PackageCancellation, PackageRefund, RefusalCharge, ReturnRequest, ReturnItem, ReturnPhoto }) {
  /** Changes a refusal charge only while it is still as expected, so it is never paid or waived twice. Returns whether it did. */
  @InjectManager()
  async moveRefusalCharge(where: { id: string; status: "owed" | "paid"; customer_id?: string | null }, to: RefusalMove, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<boolean> {
    return this.moveRefusalCharge_(where, to, ctx)
  }

  @InjectTransactionManager()
  protected async moveRefusalCharge_(where: { id: string; status: "owed" | "paid"; customer_id?: string | null }, to: RefusalMove, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<boolean> {
    const rows = (await ctx.transactionManager!.execute("select customer_id from refusal_charge where id = ? and status = ? and deleted_at is null for update", [where.id, where.status], "all")) as { customer_id: string | null }[]
    if (!rows.length || (where.customer_id !== undefined && rows[0].customer_id !== where.customer_id)) return false
    await this.updateRefusalCharges({ id: where.id, ...to }, ctx)
    return true
  }
}

export default OrderCareModuleService
