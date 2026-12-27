import { MedusaService } from "@medusajs/framework/utils"
import FeeVersion from "./models/fee-version"
import MoneyRuleVersion from "./models/money-rule-version"

class CommissionModuleService extends MedusaService({ FeeVersion, MoneyRuleVersion }) {
  /** The fee version in force at a moment, or null while the launch fees still apply. */
  async versionAt(at: Date) {
    const [row] = await this.listFeeVersions({ effective_from: { $lte: at } }, { order: { effective_from: "DESC" }, take: 1 })
    return row ?? null
  }

  /** The money rules in force at a moment, or null while the starting rules still apply. */
  async moneyVersionAt(at: Date) {
    const [row] = await this.listMoneyRuleVersions({ effective_from: { $lte: at } }, { order: { effective_from: "DESC" }, take: 1 })
    return row ?? null
  }
}

export default CommissionModuleService
