import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { createHash } from "node:crypto"
import { POLICY_MODULE } from "../../../../modules/policy"
import type PolicyModuleService from "../../../../modules/policy/service"
import type { AdminCreatePolicyVersionType, AdminPoliciesQueryType } from "./validators"

/** GET /admin/v1/policies: published policy versions, newest first. */
export async function GET(req: AuthenticatedMedusaRequest<unknown, AdminPoliciesQueryType>, res: MedusaResponse) {
  const { type, limit, offset } = req.validatedQuery as AdminPoliciesQueryType
  const policies: PolicyModuleService = req.scope.resolve(POLICY_MODULE)
  const [rows, count] = await policies.listAndCountPolicyVersions(type ? { type } : {}, {
    select: ["id", "type", "version", "effective_from", "content_hash", "created_at"],
    order: { effective_from: "DESC" },
    skip: offset,
    take: limit,
  })
  res.json({ policies: rows, count, limit, offset })
}

/**
 * POST /admin/v1/policies: publish a new version (never edits an old one).
 * SECURITY: content is stored as written and must only ever be shown as
 * plain text (Seller Centre renders it as text blocks). Sanitise it first if
 * it is ever rendered as HTML or rich markdown.
 * Orders and acceptances keep the version that applied to them.
 */
export async function POST(req: AuthenticatedMedusaRequest<AdminCreatePolicyVersionType>, res: MedusaResponse) {
  const body = req.validatedBody
  const policies: PolicyModuleService = req.scope.resolve(POLICY_MODULE)
  const [same] = await policies.listPolicyVersions({ type: body.type, version: body.version })
  if (same) throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, `Version ${body.version} already exists. Publish a new version number.`)
  const [latest] = await policies.listPolicyVersions({ type: body.type }, { order: { effective_from: "DESC" }, take: 1 })
  if (latest && new Date(body.effective_from) < new Date(latest.effective_from)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "A new version can't take effect before the latest one.")
  }
  const created = await policies.createPolicyVersions({
    ...body,
    content_hash: createHash("sha256").update(body.content).digest("hex"),
  })
  res.status(201).json({ policy: { id: created.id, type: created.type, version: created.version, effective_from: created.effective_from } })
}
