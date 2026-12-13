import { MedusaService } from "@medusajs/framework/utils"
import PolicyVersion from "./models/policy-version"

class PolicyModuleService extends MedusaService({ PolicyVersion }) {
  /** The version of a policy in force at a moment (default: now). */
  async currentVersion(type: string, at: Date = new Date()) {
    const [row] = await this.listPolicyVersions(
      { type: type as never, effective_from: { $lte: at } },
      { order: { effective_from: "DESC" }, take: 1 }
    )
    return row ?? null
  }
}

export default PolicyModuleService
