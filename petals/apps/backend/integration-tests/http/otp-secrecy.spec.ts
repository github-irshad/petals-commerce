import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"

jest.setTimeout(3 * 60 * 1000)

type Row = Record<string, any>

// Sign-in codes never go through the SMS / WhatsApp message channels (#92): no message row and no log line holds one.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let codes: string[]
    let logLines: string[]
    let stdout: string[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "otp-secrecy", type: "publishable", created_by: "test" })
      await container.resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })
      store = { headers: { "x-publishable-api-key": key.token } }
      codes = []
      logLines = []
      stdout = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      const logger = container.resolve(ContainerRegistrationKeys.LOGGER) as any
      for (const level of ["info", "warn", "error", "debug", "log"]) {
        if (typeof logger[level] !== "function") continue
        const orig = logger[level].bind(logger)
        jest.spyOn(logger, level).mockImplementation((...args: unknown[]) => {
          logLines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "))
          return orig(...args)
        })
      }
      const write = process.stdout.write.bind(process.stdout)
      jest.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
        stdout.push(String(chunk))
        return (write as any)(chunk, ...rest)
      }) as any)
    })
    afterEach(() => jest.restoreAllMocks())

    it("keeps sign-in codes out of message rows and logs", async () => {
      expect((await api.post("/store/v1/auth/otp/send", { phone: "9847033333" }, store)).status).toBe(202)
      const code = codes.at(-1)!
      expect(code).toMatch(/^\d{6}$/)
      const rows = (await getContainer().resolve(Modules.NOTIFICATION).listNotifications({ channel: ["sms", "whatsapp"] } as never, { select: ["id", "data", "idempotency_key", "to"] } as never)) as unknown as Row[]
      expect(rows).toEqual([])
      // The only place the code shows is develop's DEV inbox email (template shopper-otp-dev, development
      // and tests only, #33): Medusa's local email provider prints it when no SMTP is set. Nothing from
      // the message channels (#92) or anywhere else does.
      const devInbox = (l: string) => /channel: 'email' with template: 'shopper-otp-dev'/.test(l)
      expect(logLines.filter((l) => !devInbox(l)).join("\n")).not.toContain(code)
      expect(stdout.join("").split("\n").filter((l) => !devInbox(l)).join("\n")).not.toContain(code)
      const withCode = ((await getContainer().resolve(Modules.NOTIFICATION).listNotifications({} as never, { select: ["id", "template", "channel", "data", "idempotency_key"] } as never)) as unknown as Row[]).filter((n) => JSON.stringify(n).includes(code))
      expect(withCode.map((n) => [n.template, n.channel])).toEqual([["shopper-otp-dev", "email"]])
      // The code still signs the shopper in.
      expect((await api.post("/store/v1/auth/otp/verify", { phone: "9847033333", code }, store)).status).toBe(200)
    })
  },
})
