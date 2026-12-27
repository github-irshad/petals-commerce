import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { HELP_MODULE } from "../../src/modules/help"
import sbmSellerHelp from "../../src/migration-scripts/sbm-seller-help"
import sbmSellerHelpFeeRates from "../../src/migration-scripts/sbm-seller-help-fee-rates"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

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

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let seller: { headers: Record<string, string> }
    let other: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmSellerHelp({ container } as never)
      await sbmSellerHelp({ container } as never) // runs twice without duplicates
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      const adminIdentity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "mike@test.local" }] })
      admin = tokenFor(container, "user", adminUser.id, adminIdentity.id)
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) => (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kerala-botanics", display_name: "Kerala Botanics", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
      ])
      for (const s of [a, b]) {
        await sellers.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Spice Road", city: "Kochi", state: "KL", pincode: "682002" })
      }
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@botanics.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
    })

    it("gives sellers every tip and the FAQs for a page, searches them and counts what's opened or not found", async () => {
      const page = (await api.get("/seller/v1/help?page=bulk-upload", seller)).data
      expect(page.tips.hsn.title).toBe("HSN code")
      expect(page.tips.tcs.body).toContain("0.5%")
      expect(page.faqs.length).toBeGreaterThan(1)
      expect(page.faqs.every((f: { pages: string[] }) => f.pages.includes("bulk-upload"))).toBe(true)
      const all = (await api.get("/seller/v1/help", seller)).data.faqs
      expect(all.length).toBeGreaterThan(page.faqs.length)

      const found = (await api.get("/seller/v1/help/search?q=" + encodeURIComponent("Batch ships"), seller)).data.faqs
      expect(found[0].question).toBe("Which batch ships first?")
      expect((await api.get("/seller/v1/help/search?q=xyzzy%20plugh", seller)).data.faqs).toEqual([])
      await api.get("/seller/v1/help/search?q=XYZZY%20%20plugh", seller)

      expect((await api.post(`/seller/v1/help/faqs/${found[0].id}/opened`, {}, seller)).status).toBe(204)
      await api.post(`/seller/v1/help/faqs/${found[0].id}/opened`, {}, other)
      expect((await api.post(`/seller/v1/help/faqs/help_NOPE000000000/opened`, {}, seller).catch(fail)).status).toBe(404)

      const insights = (await api.get("/admin/v1/help/insights", admin)).data
      expect(insights.most_opened[0]).toMatchObject({ id: found[0].id, opened_count: 2 })
      expect(insights.failed_searches).toEqual([expect.objectContaining({ query: "xyzzy plugh", count: 2 })])

      // Not for shoppers or signed-out visitors.
      expect((await api.get("/seller/v1/help").catch(fail)).status).toBe(401)
      expect((await api.get("/seller/v1/help?page=Bad%20Page", seller).catch(fail)).status).toBe(400)
      expect((await api.get("/seller/v1/help/search?q=a", seller).catch(fail)).status).toBe(400)
    })

    it("takes the fee rates out of the starter texts, but leaves a text the admin edited", async () => {
      const container = getContainer()
      const help = container.resolve(HELP_MODULE) as any
      const [tip] = await help.listHelpEntries({ kind: "tip", key: "fee" })
      const [faq] = await help.listHelpEntries({ kind: "faq", title: "How are fees worked out?" })
      const old = "For each sale we keep a commission on the item price and one fixed fee per order, plus 18% GST on those fees. At launch that is 12% and ₹20. 'You get' is the price minus these for one item sold on its own, before TCS and TDS."
      const edited = "Our own words: 12% and ₹20."
      await help.updateHelpEntries([{ id: tip.id, body: old }, { id: faq.id, body: edited }])
      await sbmSellerHelpFeeRates({ container } as never)
      expect((await help.retrieveHelpEntry(tip.id)).body).toBe(tip.body)
      expect(tip.body).not.toContain("12%")
      expect((await help.retrieveHelpEntry(faq.id)).body).toBe(edited)
    })

    it("lets the admin change a tip without a deploy, add a Malayalam one and FAQs, and hide or delete them", async () => {
      const list = (await api.get("/admin/v1/help", admin)).data.help_entries
      const hsn = list.find((e: { key: string }) => e.key === "hsn")
      await api.post(`/admin/v1/help/${hsn.id}`, { body: "Updated HSN help." }, admin)
      expect((await api.get("/seller/v1/help", seller)).data.tips.hsn.body).toBe("Updated HSN help.")

      // Malayalam where there is one, English for the rest.
      await api.post("/admin/v1/help", { kind: "tip", key: "hsn", locale: "ml", title: "HSN കോഡ്", body: "ഉൽപ്പന്നത്തിന്റെ HSN കോഡ്." }, admin)
      const ml = (await api.get("/seller/v1/help?locale=ml", seller)).data.tips
      expect(ml.hsn.title).toBe("HSN കോഡ്")
      expect(ml.tcs.title).toBe("TCS (tax collected at source)")

      const faq = (await api.post("/admin/v1/help", { kind: "faq", pages: ["orders"], title: "How do I print a label?", body: "From the order, choose Print label." }, admin)).data.help_entry
      expect((await api.get("/seller/v1/help?page=orders", seller)).data.faqs.map((f: { id: string }) => f.id)).toEqual([faq.id])
      await api.post(`/admin/v1/help/${faq.id}`, { is_published: false }, admin)
      expect((await api.get("/seller/v1/help?page=orders", seller)).data.faqs).toEqual([])
      await api.delete(`/admin/v1/help/${faq.id}`, admin)
      expect((await api.get("/admin/v1/help", admin)).data.help_entries.find((e: { id: string }) => e.id === faq.id)).toBeUndefined()

      const bad = (body: object) => api.post("/admin/v1/help", body, admin).catch(fail)
      expect((await bad({ kind: "tip", key: "hsn", title: "Again", body: "Dup" })).status).toBe(422)
      expect((await bad({ kind: "tip", title: "No key", body: "x" })).status).toBe(400)
      expect((await bad({ kind: "faq", pages: [], title: "No page", body: "x" })).status).toBe(400)
      expect((await bad({ kind: "faq", pages: ["products"], title: "<script>", body: "x" })).status).toBe(400)
      expect((await bad({ kind: "faq", pages: ["products"], title: "Q", body: "A", opened_count: 99 })).status).toBe(400)
      // Sellers can't edit.
      expect((await api.post(`/admin/v1/help/${hsn.id}`, { body: "x" }, seller).catch(fail)).status).toBe(401)
    })
  },
})
