import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { declare } from "../helpers/declaration"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { decideSellerApplicationWorkflow } from "../../src/workflows/seller-verification"

jest.setTimeout(3 * 60 * 1000)

const fail = (error: { response: { status: number } }) => error.response

function tokenFor(container: MedusaContainer, actorType: string, actorId: string, identityId: string) {
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  return {
    headers: {
      authorization: `Bearer ${generateJwtToken(
        { actor_id: actorId, actor_type: actorType, auth_identity_id: identityId, app_metadata: {} },
        { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
      )}`,
    },
  }
}

const waitFor = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
  for (let i = 0; i < 40; i++) {
    const v = await read()
    if (ok(v)) return v
    await new Promise((r) => setTimeout(r, 250))
  }
  return read()
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let sellerId: string
    let owner: { headers: Record<string, string> }
    let staff: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }

    const sent = (resource: string) =>
      getContainer()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ resource_id: resource }, { select: ["to", "channel", "template", "status", "data"] })

    beforeEach(async () => {
      const container = getContainer()
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) =>
        (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const s = await sellers.createSellers({ handle: "kochi-looms", display_name: "Kochi Looms", status: "submitted" })
      sellerId = s.id
      const [o, st] = await sellers.createSellerUsers([
        { email: "anu@kochi.test", phone: "9847012345", seller_id: s.id, status: "active", email_verified_at: new Date(), role: "owner" },
        { email: "staff@kochi.test", seller_id: s.id, status: "active", email_verified_at: new Date(), role: "staff" },
      ])
      owner = tokenFor(container, SELLER_ACTOR, o.id, await identity(o.email))
      staff = tokenFor(container, SELLER_ACTOR, st.id, await identity(st.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "ops@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("ops@test.local"))
    })

    it("lets the owner choose channels, and refuses staff and bad input", async () => {
      expect((await api.get("/seller/v1/settings/notifications", owner)).data.notifications.channels).toEqual(["email"])
      const saved = await api.post("/seller/v1/settings/notifications", { channels: ["email", "whatsapp"] }, owner)
      expect(saved.data.notifications.channels).toEqual(["email", "whatsapp"])
      expect((await api.post("/seller/v1/settings/notifications", { channels: ["email"] }, staff).catch(fail)).status).toBe(403)
      expect((await api.post("/seller/v1/settings/notifications", { channels: [] }, owner).catch(fail)).status).toBe(400)
      expect((await api.post("/seller/v1/settings/notifications", { channels: ["pigeon"] }, owner).catch(fail)).status).toBe(400)
    })

    it("tells the seller about application decisions on each chosen channel", async () => {
      await api.post("/seller/v1/settings/notifications", { channels: ["email", "whatsapp"] }, owner)
      await decideSellerApplicationWorkflow(getContainer()).run({
        input: { seller_id: sellerId, admin_id: "user_x", action: "request_changes", note: "Please re-upload your PAN card." },
      })
      const rows = await waitFor(() => sent(sellerId), (r) => r.length >= 2)
      expect(rows.map((r) => [r.channel, r.to, r.template, r.status]).sort()).toEqual([
        ["email", "anu@kochi.test", "seller-application-changes", "success"],
        ["whatsapp", "+919847012345", "seller-application-changes", "success"],
      ])
      const whatsapp = rows.find((r) => r.channel === "whatsapp")!
      expect(String((whatsapp.data as { text: string }).text)).toContain("A few things to fix")
    })

    it("tells the seller when a product is sent back, with the reason", async () => {
      const container = getContainer()
      await container.resolve<SellerModuleService>(SELLER_MODULE).updateSellers({ id: sellerId, status: "approved" })
      const { result: [p] } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: sellerId },
          products: [{ title: "Kasavu saree", status: ProductStatus.DRAFT, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, prices: [] }] }],
        },
      })
      await declare(api, p.id, admin)
      await api.post(`/seller/v1/products/${p.id}/submit`, {}, owner)
      await api.post(`/admin/v1/products/${p.id}/listing/decision`, { action: "send_back", reason: "Photos are too dark." }, admin)
      const rows = await waitFor(() => sent(sellerId), (r) => r.some((x) => x.template === "seller-product-sent-back"))
      const email = rows.find((r) => r.template === "seller-product-sent-back")!
      expect(email).toMatchObject({ channel: "email", to: "anu@kochi.test", status: "success" })
      expect(email.data).toMatchObject({ product_title: "Kasavu saree", reason: "Photos are too dark." })
    })
  },
})
