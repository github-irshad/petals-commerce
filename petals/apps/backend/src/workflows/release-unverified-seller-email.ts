import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/**
 * Frees an email held by a sign-up that never confirmed it (board #201), so
 * the real owner can register. Only when the login is older than
 * SELLER_UNVERIFIED_RELEASE_DAYS (default 3) and the account never got past
 * a draft: an unconfirmed owner of a draft seller with no other users and
 * nothing saved (no business details, address, bank or document), or a login
 * that never became a seller. Anything else is left alone.
 */
export const releaseDays = () => Math.max(1, Number(process.env.SELLER_UNVERIFIED_RELEASE_DAYS || 3))

const releaseStep = createStep("release-unverified-seller-email", async (input: { email: string }, { container }) => {
  const auth = container.resolve(Modules.AUTH)
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const cutoff = Date.now() - releaseDays() * 24 * 60 * 60_000

  const [provider] = await auth.listProviderIdentities(
    { provider: "emailpass", entity_id: input.email },
    { select: ["id", "auth_identity_id"] }
  )
  if (!provider?.auth_identity_id) return new StepResponse({ released: false })
  const identity = (await auth.retrieveAuthIdentity(provider.auth_identity_id, {
    select: ["id", "app_metadata", "created_at"],
  })) as unknown as { id: string; app_metadata: Record<string, unknown> | null; created_at: string | Date }
  const meta = (identity.app_metadata ?? {}) as Record<string, unknown>
  // Only seller logins (or logins with no actor at all) are ever released.
  const otherActors = Object.keys(meta).filter((k) => k.endsWith("_id") && k !== "seller_user_id")
  if (otherActors.length) return new StepResponse({ released: false })

  const [user] = await sellers.listSellerUsers(
    { email: input.email },
    { relations: ["seller", "seller.users", "seller.addresses", "seller.bank_accounts", "seller.documents"] }
  )
  if (user) {
    const seller = user.seller
    const alone = (seller?.users ?? []).filter(Boolean).length <= 1
    const old = new Date(user.created_at).getTime() < cutoff
    // Never release a sign-up that saved anything: an unconfirmed account
    // can't save details now, so real data means a real person's draft.
    const savedNothing =
      !!seller &&
      (seller.onboarding_step ?? 0) === 0 &&
      !seller.gstin_hash &&
      !(seller.addresses ?? []).filter(Boolean).length &&
      !(seller.bank_accounts ?? []).filter(Boolean).length &&
      !(seller.documents ?? []).filter(Boolean).length
    if (user.email_verified_at || !old || !alone || !seller || seller.status !== "draft" || !savedNothing) {
      return new StepResponse({ released: false })
    }
    await sellers.softDeleteSellerUsers([user.id])
    await sellers.softDeleteSellers([seller.id])
  } else if (new Date(identity.created_at).getTime() >= cutoff) {
    return new StepResponse({ released: false })
  }
  await auth.deleteAuthIdentities([identity.id])
  logger.info(`release-unverified-seller-email: released an unconfirmed sign-up older than ${releaseDays()} days`)
  return new StepResponse({ released: true })
})

export const releaseUnverifiedSellerEmailWorkflow = createWorkflow(
  "release-unverified-seller-email",
  (input: { email: string }) => new WorkflowResponse(releaseStep(input))
)
