import { MemoryCounterStore } from "../counter-store"
import { ipBucket, loginKey } from "../rate-limit"
import { otpLimits } from "../otp/limits"

describe("ipBucket", () => {
  it("keeps IPv4 addresses as they are", () => {
    expect(ipBucket("203.0.113.7")).toBe("203.0.113.7")
  })

  it("groups IPv6 addresses by /64, so one host can't rotate through its range", () => {
    expect(ipBucket("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64")
    expect(ipBucket("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64")
    expect(ipBucket("2001:0db8:0001:0002::9")).toBe("2001:db8:1:2::/64")
    expect(ipBucket("2001:db8::1")).toBe("2001:db8:0:0::/64")
    expect(ipBucket("::1")).toBe("0:0:0:0::/64")
  })

  it("treats IPv4-mapped IPv6 as IPv4", () => {
    expect(ipBucket("::ffff:203.0.113.7")).toBe("203.0.113.7")
  })

  it("leaves anything else alone", () => {
    expect(ipBucket("unknown")).toBe("unknown")
  })
})

describe("loginKey", () => {
  const req = (extra: object) => ({ ip: "2001:db8:1:2::5", get: () => undefined, ...extra }) as never
  it("counts per signed-in login, whatever the IP", () => {
    expect(loginKey(req({ auth_context: { auth_identity_id: "authid_1" } }))).toBe("identity:authid_1")
  })
  it("falls back to the visitor's IP bucket", () => {
    expect(loginKey(req({}))).toBe("2001:db8:1:2::/64")
  })
})

describe("otpLimits", () => {
  const logger = { error: jest.fn() }
  const make = (over: Partial<Parameters<typeof otpLimits>[0]> = {}) =>
    otpLimits({ store: new MemoryCounterStore(), maxSendsPerDay: 3, maxSendsPerHourAll: 5, ...over })

  beforeEach(() => logger.error.mockReset())

  it("caps codes per number per day", async () => {
    const l = make()
    for (let i = 0; i < 3; i++) await l.beforeSend("+919800000001", logger)
    await expect(l.beforeSend("+919800000001", logger)).rejects.toThrow("Too many codes for this number today")
    // Other numbers are not affected.
    await expect(l.beforeSend("+919800000002", logger)).resolves.toBeInstanceOf(Function)
  })

  it("gives a send back when no code went out", async () => {
    const l = make()
    for (let i = 0; i < 5; i++) await (await l.beforeSend("+919800000001", logger))!()
    await expect(l.beforeSend("+919800000001", logger)).resolves.toBeInstanceOf(Function)
  })

  it("pauses new numbers past the hourly total, keeps known ones going, and logs it once", async () => {
    const l = make({ maxSendsPerDay: 100 })
    for (let i = 0; i < 5; i++) await l.beforeSend(`+91980000000${i}`, logger)
    // New numbers: no code (null), and the caller gives the usual reply.
    await expect(l.beforeSend("+919800000009", logger)).resolves.toBeNull()
    await expect(l.beforeSend("+919800000008", logger)).resolves.toBeNull()
    // Numbers with an account still get codes.
    await expect(l.beforeSend("+919800000007", logger, { hasAccount: true })).resolves.toBeInstanceOf(Function)
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  it("leaves no per-number count behind when paused", async () => {
    const store = new MemoryCounterStore()
    const paused = otpLimits({ store, maxSendsPerDay: 1, maxSendsPerHourAll: 0 })
    await expect(paused.beforeSend("+919800000001", logger)).resolves.toBeNull()
    await store.clear("otp:send-all")
    const later = otpLimits({ store, maxSendsPerDay: 1, maxSendsPerHourAll: 5 })
    await expect(later.beforeSend("+919800000001", logger)).resolves.toBeInstanceOf(Function)
  })
})
