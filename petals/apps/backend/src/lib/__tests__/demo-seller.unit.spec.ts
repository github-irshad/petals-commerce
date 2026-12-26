import { ensureDemoSeller } from "../demo-seller"

describe("ensureDemoSeller (EC-254)", () => {
  const env = process.env.NODE_ENV
  const set = (value: string | undefined) => Object.assign(process.env, { NODE_ENV: value })
  afterEach(() => set(env))

  const service = { listSellers: jest.fn(async () => []), createSellers: jest.fn(async () => ({ id: "sel_demo" })) }
  const container = { resolve: () => service } as never

  it("refuses to add demo data in production", async () => {
    set("production")
    await expect(ensureDemoSeller(container)).rejects.toThrow("Demo data can't be added in production.")
    expect(service.createSellers).not.toHaveBeenCalled()
  })

  it("creates the demo seller elsewhere", async () => {
    await expect(ensureDemoSeller(container)).resolves.toBe("sel_demo")
  })
})
