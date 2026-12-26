/**
 * Data for the browser tests (#66, apps/storefront/e2e). Run by e2e/run.mjs, never by hand:
 * it creates sign-ins with a known password, so it refuses any database but petals_e2e.
 */
import type { ExecArgs, IAuthModuleService } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { ensureDemoSeller } from "../lib/demo-seller"
import { SBM_BRAND_CONFIG } from "../lib/sbm-channel"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { BRAND_CONFIG_MODULE } from "../modules/brand-config"
import type BrandConfigModuleService from "../modules/brand-config/service"
import seedSbmDemo from "./seed-sbm-demo"

export default async function seedE2e({ container, args }: ExecArgs) {
  const database = new URL(process.env.DATABASE_URL ?? "postgres://none/none").pathname
  const { E2E_PASSWORD: password, E2E_SELLER_EMAIL: sellerEmail, E2E_ADMIN_EMAIL: adminEmail, E2E_PHOTO_URL: photo } = process.env
  if (process.env.NODE_ENV === "production" || database !== "/petals_e2e" || !password || !sellerEmail || !adminEmail || !photo) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This script only fills the browser tests' own database (petals_e2e).")
  }
  await seedSbmDemo({ container, args })

  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const brands: BrandConfigModuleService = container.resolve(BRAND_CONFIG_MODULE)
  const auth: IAuthModuleService = container.resolve(Modules.AUTH)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const signIn = async (email: string, app_metadata: Record<string, string>) => {
    const { authIdentity, error } = await auth.register("emailpass", { url: "", headers: {}, query: {}, protocol: "http", body: { email, password } })
    if (!authIdentity) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Could not add a sign-in: ${error}`)
    await auth.updateAuthIdentities({ id: authIdentity.id, app_metadata })
  }

  const [brand] = await brands.listBrandConfigs({ handle: SBM_BRAND_CONFIG.handle }, { select: ["id"] })
  await brands.updateBrandConfigs({ id: brand.id, cod_enabled: true })

  const sellerId = await ensureDemoSeller(container)
  await sellers.updateSellers({ id: sellerId, city: "Kochi", state: "KL" })
  await sellers.createSellerAddresses({ seller_id: sellerId, type: "pickup", contact_name: "Anu", phone: "+919847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" })
  const owner = await sellers.createSellerUsers({ email: sellerEmail, name: "Anu", phone: "+919847012345", seller_id: sellerId, role: "owner", status: "active", email_verified_at: new Date() })
  await signIn(sellerEmail, { seller_user_id: owner.id })

  const admin = await container.resolve(Modules.USER).createUsers({ email: adminEmail })
  await signIn(adminEmail, { user_id: admin.id })

  const { data: products } = await query.graph({ entity: "product", fields: ["id"], filters: { handle: "sbm-demo-handloom-cotton-kurta" } })
  await updateProductsWorkflow(container).run({ input: { products: [{ id: products[0].id, thumbnail: photo, images: [{ url: photo }] }] } })
}
