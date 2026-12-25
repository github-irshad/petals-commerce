import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response
type Row = Record<string, any>

// Sign-in codes over the SMS / WhatsApp channels (#92): the code is sent, never kept.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let texts: string[]
    let logLines: string[]
    let breakSms: boolean

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "otp-ch", type: "publishable", created_by: "test" })
      await container.resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })
      store = { headers: { "x-publishable-api-key": key.token } }
      texts = []
      logLines = []
      breakSms = false
      process.env.OTP_PROVIDER = "sms"
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp") texts.push(n.data.text)
        const out = await original(n)
        // A vendor that fails after the row was written.
        if (breakSms && n.channel === "sms") throw Object.assign(new Error("vendor down"), { code: "EVENDOR" })
        return out
      })
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER) as any
      for (const level of ["info", "warn", "error", "debug", "log"]) {
        if (typeof logger[level] !== "function") continue
        const orig = logger[level].bind(logger)
        jest.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
          logLines.push(args.map(String).join(" "))
          return orig(...args)
        })
      }
    })
    afterEach(() => {
      delete process.env.OTP_PROVIDER
      jest.restoreAllMocks()
    })

    const stored = async () =>
      (await getContainer().resolve(Modules.NOTIFICATION).listNotifications({ template: "shopper-otp" } as never, { select: ["id", "data", "idempotency_key", "channel"] } as never)) as unknown as Row[]
    const codeOf = (text: string) => /^(\d{6}) is your/.exec(text)?.[1] as string

    it("sends the code by SMS, masks the stored text and keys it without the number or code; sign-in still works", async () => {
      expect((await api.post("/store/v1/auth/otp/send", { phone: "9847012345" }, store)).status).toBe(202)
      const code = codeOf(texts[0])
      expect(code).toMatch(/^\d{6}$/)
      const rows = await stored()
      expect(rows).toHaveLength(1)
      expect(rows[0].channel).toBe("sms")
      expect(rows[0].data.text).toBe("[sign-in code hidden]")
      expect(rows[0].idempotency_key).not.toContain(code)
      expect(rows[0].idempotency_key).not.toContain("9847012345")
      expect(JSON.stringify(rows)).not.toContain(code)
      expect(logLines.join("\n")).not.toContain(code)
      // The code itself still signs the shopper in.
      const v = await api.post("/store/v1/auth/otp/verify", { phone: "9847012345", code }, store)
      expect(v.status).toBe(200)
    })

    it("masks the stored text when the send fails after the row was written", async () => {
      breakSms = true
      const res = await api.post("/store/v1/auth/otp/send", { phone: "9847022222" }, store).catch(fail)
      expect(res.status).toBeGreaterThanOrEqual(400)
      const code = codeOf(texts[0])
      const rows = await stored()
      expect(rows.length).toBeGreaterThanOrEqual(1)
      for (const r of rows) expect(r.data.text).toBe("[sign-in code hidden]")
      expect(JSON.stringify(rows)).not.toContain(code)
      expect(logLines.join("\n")).not.toContain(code)
    })
  },
})
