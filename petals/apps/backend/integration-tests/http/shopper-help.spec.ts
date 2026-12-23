import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmSellerHelp from "../../src/migration-scripts/sbm-seller-help"
import sbmShopperHelp from "../../src/migration-scripts/sbm-shopper-help"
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
  },
})
