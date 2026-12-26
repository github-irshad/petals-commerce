import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmSellerHelp from "../../src/migration-scripts/sbm-seller-help"
import sbmShopperHelp from "../../src/migration-scripts/sbm-shopper-help"
import sbmShopperHelpFaqs from "../../src/migration-scripts/sbm-shopper-help-faqs"
import { HELP_MODULE } from "../../src/modules/help"
import { SHOPPER_HELP } from "../../src/lib/shopper-help-content"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response
type Row = Record<string, any>

// Shop help centre (board #184): shopper questions by topic and search, apart from seller help.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmSellerHelp({ container } as never)
      await sbmShopperHelp({ container } as never)
      const { data: keys } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "api_key", fields: ["token"], filters: { type: "publishable" } })
      store = { headers: { "x-publishable-api-key": keys[0].token } }
    })

    it("lists the shop's questions, by topic, without seller help", async () => {
      const all = (await api.get("/store/v1/help", store)).data.faqs as Row[]
      expect(all).toHaveLength(SHOPPER_HELP.length)
      expect(all.map((f) => f.question)).not.toContain("Why isn't my product live yet?")
      const common = (await api.get("/store/v1/help?page=common", store)).data.faqs as Row[]
      expect(common.length).toBeGreaterThanOrEqual(6)
      expect(common.every((f) => f.pages.includes("common"))).toBe(true)
      const account = (await api.get("/store/v1/help?page=account", store)).data.faqs as Row[]
      expect(account.map((f) => f.question)).toContain("My sign-in code isn't arriving")
      expect((await api.get("/store/v1/help?page=<x>", store).catch(fail)).status).toBe(400)
      expect((await api.get("/store/v1/help").catch(fail)).status).toBe(400)
    })

    it("searches the shop's questions and counts searches that found nothing", async () => {
      const hits = (await api.get("/store/v1/help/search?q=refund", store)).data.faqs as Row[]
      expect(hits[0].question).toBe("When will I get my refund?")
      // Seller-only answers never show to shoppers.
      expect((await api.get("/store/v1/help/search?q=HSN", store)).data.faqs).toEqual([])
      const help = getContainer().resolve(HELP_MODULE) as any
      const misses = await help.listHelpSearchMisses({ audience: "shopper" })
      expect(misses.map((m: Row) => m.query)).toEqual(["hsn"])
      expect((await api.get("/store/v1/help/search?q=a", store).catch(fail)).status).toBe(400)
    })

    it("never keeps searches that look like personal data, caps new terms and purges old ones", async () => {
      const help = getContainer().resolve(HELP_MODULE) as any
      for (const q of ["asha@example.com", "9811111111", "+91 98111 11111", "order 123456", "card 4111-1111-1111"]) {
        expect((await api.get(`/store/v1/help/search?q=${encodeURIComponent(q)}`, store)).data.faqs).toEqual([])
      }
      expect(await help.listHelpSearchMisses({ audience: "shopper" })).toEqual([])

      // Past the cap, new terms aren't added but existing ones keep counting.
      await help.recordMiss("shopper", "silk saree", 2)
      await help.recordMiss("shopper", "kasavu", 2)
      await help.recordMiss("shopper", "gift wrap", 2)
      await help.recordMiss("shopper", "kasavu", 2)
      const rows = await help.listHelpSearchMisses({ audience: "shopper" })
      expect(rows.map((r: Row) => [r.query, r.count]).sort()).toEqual([["kasavu", 2], ["silk saree", 1]])

      // Purge: one-off terms after 30 days, everything after 180.
      const kasavu = rows.find((r: Row) => r.query === "kasavu")
      const silk = rows.find((r: Row) => r.query === "silk saree")
      await help.updateHelpSearchMisses([{ id: silk.id, last_at: new Date(Date.now() - 40 * 86_400_000) }, { id: kasavu.id, last_at: new Date(Date.now() - 40 * 86_400_000), count: 5 }])
      expect(await help.purgeMisses()).toBe(1)
      expect((await help.listHelpSearchMisses({ audience: "shopper" })).map((r: Row) => r.query)).toEqual(["kasavu"])
      await help.updateHelpSearchMisses({ id: kasavu.id, last_at: new Date(Date.now() - 200 * 86_400_000) })
      expect(await help.purgeMisses()).toBe(1)
    })

    it("shows the admin each audience's insights apart", async () => {
      const container = getContainer()
      const user = await container.resolve(Modules.USER).createUsers({ email: "ops@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "ops@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const admin = { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}` } }
      const help = container.resolve(HELP_MODULE) as any
      await help.recordMiss("shopper", "gift wrap")
      await help.recordMiss("seller", "payout date")
      const shop = (await api.get("/admin/v1/help/insights?audience=shopper", admin)).data
      expect(shop.failed_searches.map((m: Row) => m.query)).toEqual(["gift wrap"])
      const seller = (await api.get("/admin/v1/help/insights", admin)).data
      expect(seller.failed_searches.map((m: Row) => m.query)).toEqual(["payout date"])
      expect((await api.get("/admin/v1/help/insights?audience=all", admin).catch(fail)).status).toBe(400)
    })

    it("seeds once and never brings back what the admin changed or deleted", async () => {
      const help = getContainer().resolve(HELP_MODULE) as any
      const [cod] = await help.listHelpEntries({ audience: "shopper", title: "Why can't I use cash on delivery?" })
      await help.updateHelpEntries({ id: cod.id, body: "Edited by the admin." })
      const [lab] = await help.listHelpEntries({ audience: "shopper", title: "How do I read a product's lab report?" })
      await help.softDeleteHelpEntries([lab.id])
      await sbmShopperHelp({ container: getContainer() } as never)
      const all = (await api.get("/store/v1/help", store)).data.faqs as Row[]
      expect(all).toHaveLength(SHOPPER_HELP.length - 1)
      expect(all.find((f) => f.id === cod.id)?.answer).toBe("Edited by the admin.")
    })

    it("brings an older shop's answers up to date, but not the admin's own (#62)", async () => {
      const help = getContainer().resolve(HELP_MODULE) as any
      const row = async (title: string) => (await help.listHelpEntries({ audience: "shopper", title }))[0]
      const now = (title: string) => SHOPPER_HELP.find((h) => h.title === title)!.body
      // As the shop was before: no cancel question, the old text about sellers, an answer the admin wrote
      await help.deleteHelpEntries([(await row("Can I cancel my order?")).id])
      await help.updateHelpEntries({ id: (await row("Who are the sellers?")).id, body: "Every product is hand-picked by Mike and sold by a verified seller. Each package on your order page shows which seller it's from." })
      await help.updateHelpEntries({ id: (await row("How do returns work?")).id, body: "Edited by the admin." })
      await sbmShopperHelpFaqs({ container: getContainer() } as never)
      expect((await row("Can I cancel my order?")).body).toBe(now("Can I cancel my order?"))
      expect((await row("Who are the sellers?")).body).toBe(now("Who are the sellers?"))
      expect((await row("How do returns work?")).body).toBe("Edited by the admin.")
      await sbmShopperHelpFaqs({ container: getContainer() } as never)
      expect((await api.get("/store/v1/help", store)).data.faqs).toHaveLength(SHOPPER_HELP.length)
    })
  },
})
