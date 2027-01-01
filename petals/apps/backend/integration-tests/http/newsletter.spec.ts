import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { NEWSLETTER_MODULE } from "../../src/modules/newsletter"
import type NewsletterModuleService from "../../src/modules/newsletter/service"
import { updateBrandConfigWorkflow } from "../../src/workflows/update-brand-config"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let sent: { to: string; data: Record<string, string> }[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "nl", type: "publishable", created_by: "test" })
      await container.resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })
      store = { headers: { "x-publishable-api-key": key.token } }

      const user = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "mike@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = {
        headers: {
          authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}`,
        },
      }

      // Capture the emails (the links are blanked in the notification log afterwards).
      sent = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        sent.push({ to: n.to, data: { ...n.data } })
        return original(n)
      })
    })

    afterEach(() => jest.restoreAllMocks())

    it("signs up with double opt-in, answers the same for known emails, confirms and unsubscribes", async () => {
      const r = await api.post("/store/v1/newsletter", { email: "Asha@Example.com" }, store)
      expect(r.status).toBe(202)
      expect(sent).toHaveLength(1)
      expect(sent[0].to).toBe("asha@example.com")
      const svc: NewsletterModuleService = getContainer().resolve(NEWSLETTER_MODULE)
      let [row] = await svc.listNewsletterSubscribers({ email: "asha@example.com" })
      expect(row.status).toBe("pending")
      expect(row.confirm_token_hash).not.toContain(sent[0].data.confirm_token)

      // Asking again straight away sends nothing new but answers the same.
      expect((await api.post("/store/v1/newsletter", { email: "asha@example.com" }, store)).data).toEqual({ ok: true })
      expect(sent).toHaveLength(1)

      expect((await api.post("/store/v1/newsletter/confirm", { token: "x".repeat(43) }, store)).data.confirmed).toBe(false)
      expect((await api.post("/store/v1/newsletter/confirm", { token: sent[0].data.confirm_token }, store)).data.confirmed).toBe(true)
      ;[row] = await svc.listNewsletterSubscribers({ email: "asha@example.com" })
      expect(row).toMatchObject({ status: "confirmed", confirm_token_hash: null })
      // A used link can't confirm again; a confirmed email isn't sent another.
      expect((await api.post("/store/v1/newsletter/confirm", { token: sent[0].data.confirm_token }, store)).data.confirmed).toBe(false)
      expect((await api.post("/store/v1/newsletter", { email: "asha@example.com" }, store)).status).toBe(202)
      expect(sent).toHaveLength(1)

      expect((await api.post("/store/v1/newsletter/unsubscribe", { token: sent[0].data.unsubscribe_token }, store)).data.unsubscribed).toBe(true)
      ;[row] = await svc.listNewsletterSubscribers({ email: "asha@example.com" })
      expect(row.status).toBe("unsubscribed")

      // The notification log doesn't keep working links.
      const logged = await getContainer().resolve(Modules.NOTIFICATION).listNotifications({ template: "newsletter-confirm" })
      expect(JSON.stringify(logged)).not.toContain(sent[0].data.confirm_token)
    })

    it("refuses bad input", async () => {
      const post = (path: string, body: object) => api.post(path, body, store).catch(fail)
      expect((await post("/store/v1/newsletter", { email: "not-an-email" })).status).toBe(400)
      expect((await post("/store/v1/newsletter", { email: "a@b.co", extra: 1 })).status).toBe(400)
      expect((await post("/store/v1/newsletter/confirm", { token: "short" })).status).toBe(400)
      expect((await api.post("/store/v1/newsletter", { email: "a@b.co" }).catch(fail)).status).toBe(400) // no publishable key
    })

    it("lets the admin edit the homepage words, shown on the store brand settings", async () => {
      const [cfg] = (await api.get("/admin/v1/brand-configs", admin)).data.brand_configs
      await api.post(`/admin/v1/brand-configs/${cfg.id}`, { homepage: { hero_heading: "New season, picked by Mike", hero_cta_href: "/categories/bags" } }, admin)
      expect((await api.get("/store/v1/brand-config", store)).data.brand_config.homepage).toEqual({ hero_heading: "New season, picked by Mike", hero_cta_href: "/categories/bags" })
      // A cleared field goes back to the shop's own words, not to the last saved ones (EC-306).
      await api.post(`/admin/v1/brand-configs/${cfg.id}`, { homepage: { hero_heading: "Second heading" } }, admin)
      expect((await api.get("/store/v1/brand-config", store)).data.brand_config.homepage).toEqual({ hero_heading: "Second heading" })
      // Undoing a save puts back exactly what was there.
      const save = updateBrandConfigWorkflow(getContainer())
      const { transaction } = await save.run({ input: { id: cfg.id, update: { homepage: { picks_title: "Picks" } } as never } })
      expect((await api.get("/store/v1/brand-config", store)).data.brand_config.homepage).toEqual({ picks_title: "Picks" })
      await save.cancel({ transaction })
      expect((await api.get("/store/v1/brand-config", store)).data.brand_config.homepage).toEqual({ hero_heading: "Second heading" })
      const bad = (homepage: object) => api.post(`/admin/v1/brand-configs/${cfg.id}`, { homepage }, admin).catch(fail)
      expect((await bad({ hero_heading: "<b>x</b>" })).status).toBe(400)
      expect((await bad({ hero_cta_href: "https://evil.example" })).status).toBe(400)
      expect((await bad({ hero_image_url: "javascript:alert(1)" })).status).toBe(400)
      expect((await bad({ unknown: "x" })).status).toBe(400)
    })
  },
})
