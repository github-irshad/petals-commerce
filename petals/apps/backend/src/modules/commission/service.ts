import { MedusaService } from "@medusajs/framework/utils"
import FeeVersion from "./models/fee-version"

class CommissionModuleService extends MedusaService({ FeeVersion }) {
  /** The fee version in force at a moment, or null while the launch fees still apply. */
  async versionAt(at: Date) {
    const [row] = await this.listFeeVersions({ effective_from: { $lte: at } }, { order: { effective_from: "DESC" }, take: 1 })
    return row ?? null
  }
}

export default CommissionModuleService
