import { decrypt, encrypt, last4, lookupHash } from "../sensitive-data"
import { panFromGstin, stateFromGstin, GSTIN, PAN, IFSC } from "../indian-ids"
import { rateLimit } from "../rate-limit"

describe("sensitive-data", () => {
  beforeAll(() => {
    process.env.SELLER_DATA_KEY = Buffer.alloc(32, 7).toString("base64")
  })

  it("round-trips and never stores the plain value", () => {
    const sealed = encrypt("32AAACM1234F1Z5")
    expect(sealed).not.toContain("32AAACM1234F1Z5")
    expect(decrypt(sealed)).toBe("32AAACM1234F1Z5")
    expect(encrypt("32AAACM1234F1Z5")).not.toBe(sealed) // random IV
  })

  it("gives a stable lookup hash and last 4", () => {
    expect(lookupHash("AAACM1234F")).toBe(lookupHash("AAACM1234F"))
    expect(lookupHash("AAACM1234F")).not.toBe(lookupHash("AAACM1234G"))
    expect(last4("123456789012")).toBe("9012")
  })

  it("rejects tampered values", () => {
    const sealed = encrypt("secret")
    const parts = sealed.split(":")
    parts[3] = Buffer.from("tampered").toString("base64")
    expect(() => decrypt(parts.join(":"))).toThrow()
  })
})

describe("indian-ids", () => {
  it("validates GSTIN, PAN and IFSC shapes", () => {
    expect(GSTIN.test("32AAACM1234F1Z5")).toBe(true)
    expect(GSTIN.test("32AAACM1234F1X5")).toBe(false)
    expect(PAN.test("AAACM1234F")).toBe(true)
    expect(PAN.test("AAAXM1234F")).toBe(false)
    expect(IFSC.test("SBIN0001234")).toBe(true)
    expect(IFSC.test("SBIN1001234")).toBe(false)
  })

  it("reads PAN and state from a GSTIN", () => {
    expect(panFromGstin("32AAACM1234F1Z5")).toBe("AAACM1234F")
    expect(stateFromGstin("32AAACM1234F1Z5")).toBe("KL")
    expect(stateFromGstin("27AAACM1234F1Z5")).toBe("MH")
  })
})

describe("rateLimit", () => {
  it("allows up to max per window, then answers 429", () => {
    process.env.RATE_LIMIT_IN_TESTS = "1"
    const limiter = rateLimit({ name: "t", windowMs: 60_000, max: 2 })
    const req = { ip: "1.2.3.4" } as never
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() }
    const next = jest.fn()
    limiter(req, res as never, next)
    limiter(req, res as never, next)
    limiter(req, res as never, next)
    expect(next).toHaveBeenCalledTimes(2)
    expect(res.status).toHaveBeenCalledWith(429)
    delete process.env.RATE_LIMIT_IN_TESTS
  })
})
