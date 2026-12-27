import type { ExecArgs } from "@medusajs/framework/types"
import { createHash } from "node:crypto"
import { POLICY_MODULE } from "../modules/policy"
import type PolicyModuleService from "../modules/policy/service"
import { SELLER_AGREEMENT_V1_2 } from "../legal/seller-agreement-v1-2"

/** Publishes seller agreement v1.2 (coupons and courier costs, #266, #267); sellers who accepted an earlier one are asked again. Skipped if it exists. */
export default async function policySellerAgreementV12({ container }: ExecArgs) {
  const policies: PolicyModuleService = container.resolve(POLICY_MODULE)
  const [existing] = await policies.listPolicyVersions({ type: SELLER_AGREEMENT_V1_2.type, version: SELLER_AGREEMENT_V1_2.version })
  if (existing) return
  await policies.createPolicyVersions({
    type: SELLER_AGREEMENT_V1_2.type,
    version: SELLER_AGREEMENT_V1_2.version,
    effective_from: new Date(SELLER_AGREEMENT_V1_2.effective_from),
    content: SELLER_AGREEMENT_V1_2.content,
    content_hash: createHash("sha256").update(SELLER_AGREEMENT_V1_2.content).digest("hex"),
  })
}
