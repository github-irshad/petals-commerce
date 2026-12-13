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
  it("allows up to max per window, then answers 429", async () => {
    process.env.RATE_LIMIT_IN_TESTS = "1"
    const limiter = rateLimit({ name: "t", windowMs: 60_000, max: 2 })
    const req = { ip: "1.2.3.4" } as never
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() }
    const next = jest.fn()
    await limiter(req, res as never, next)
    await limiter(req, res as never, next)
    await limiter(req, res as never, next)
    expect(next).toHaveBeenCalledTimes(2)
    expect(res.status).toHaveBeenCalledWith(429)
    delete process.env.RATE_LIMIT_IN_TESTS
  })
})

describe("pdfHasActiveContent", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { pdfHasActiveContent } = require("../document-files") as typeof import("../document-files")
  const { deflateSync } = require("node:zlib") as typeof import("node:zlib")

  it("passes a plain PDF", () => {
    expect(pdfHasActiveContent(Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF"))).toBe(false)
  })

  it("catches escaped names", () => {
    expect(pdfHasActiveContent(Buffer.from("%PDF-1.4\n<< /S /Java#53cript /J#53 (x) >>\n%%EOF"))).toBe(true)
  })

  it("catches actions hidden in compressed object streams", () => {
    const hidden = deflateSync(Buffer.from("<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>"))
    const pdf = Buffer.concat([
      Buffer.from("%PDF-1.5\n5 0 obj << /Type /ObjStm /Filter /FlateDecode >>\nstream\n"),
      hidden,
      Buffer.from("\nendstream\nendobj\n%%EOF"),
    ])
    expect(pdfHasActiveContent(pdf)).toBe(true)
  })

  it("refuses encrypted PDFs", () => {
    expect(pdfHasActiveContent(Buffer.from("%PDF-1.4\ntrailer << /Encrypt 7 0 R >>\n%%EOF"))).toBe(true)
  })
})

describe("encryptFile", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { encryptFile, decryptFile } = require("../sensitive-data") as typeof import("../sensitive-data")
  it("binds the file to its storage key", () => {
    process.env.SELLER_DATA_KEY = Buffer.alloc(32, 7).toString("base64")
    const sealed = encryptFile(Buffer.from("kyc"), "sellers/a/doc.pdf.enc")
    expect(decryptFile(sealed, "sellers/a/doc.pdf.enc").toString()).toBe("kyc")
    expect(() => decryptFile(sealed, "sellers/b/doc.pdf.enc")).toThrow()
  })
})

describe("reencodeDocument", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { reencodeDocument, detectDocument } = require("../document-files") as typeof import("../document-files")
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sharp = require("sharp") as typeof import("sharp")
  const photo = () =>
    sharp({ create: { width: 40, height: 20, channels: 3, background: "#cc3366" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "SECRET-EXIF" } })
      .toBuffer()

  it("drops metadata and appended data, keeps the picture", async () => {
    const original = Buffer.concat([await photo(), Buffer.from("APPENDED-PAYLOAD")])
    const out = await reencodeDocument(original, detectDocument(original))
    expect(out.includes(Buffer.from("SECRET-EXIF"))).toBe(false)
    expect(out.includes(Buffer.from("APPENDED-PAYLOAD"))).toBe(false)
    const meta = await sharp(out).metadata()
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(["jpeg", 40, 20, undefined])
  })

  it("refuses a broken photo", async () => {
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 1)])
    await expect(reencodeDocument(broken, detectDocument(broken))).rejects.toThrow("couldn't read this photo")
  })

  it("leaves PDFs alone", async () => {
    const pdf = Buffer.from("%PDF-1.4\n%%EOF")
    expect(await reencodeDocument(pdf, detectDocument(pdf))).toBe(pdf)
  })
})

describe("clientIp", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { clientIp } = require("../rate-limit") as typeof import("../rate-limit")
  const req = (h: Record<string, string>) => ({ ip: "10.0.0.1", get: (k: string) => h[k] }) as never
  afterEach(() => delete process.env.STOREFRONT_PROXY_SECRET)

  it("believes the forwarded IP only with the storefront's secret", () => {
    process.env.STOREFRONT_PROXY_SECRET = "s3cret-value"
    expect(clientIp(req({ "x-sbm-proxy-secret": "s3cret-value", "x-sbm-client-ip": "203.0.113.9" }))).toBe("203.0.113.9")
    expect(clientIp(req({ "x-sbm-proxy-secret": "wrong-value!", "x-sbm-client-ip": "203.0.113.9" }))).toBe("10.0.0.1")
    expect(clientIp(req({ "x-sbm-proxy-secret": "s3cret-value", "x-sbm-client-ip": "not-an-ip" }))).toBe("10.0.0.1")
  })

  it("ignores the header when no secret is configured", () => {
    expect(clientIp(req({ "x-sbm-proxy-secret": "", "x-sbm-client-ip": "203.0.113.9" }))).toBe("10.0.0.1")
  })
})

describe("listing rules", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { planMove, priceChangedTooMuch } = require("../listing") as typeof import("../listing")
  it("allows only lifecycle moves", () => {
    expect(planMove("draft", "submit").to).toBe("pending")
    expect(planMove("pending", "approve").to).toBe("live")
    expect(() => planMove("draft", "approve")).toThrow("can't be approved")
    expect(() => planMove("live", "submit")).toThrow()
  })
  it("flags price moves over 30% either way, and new prices", () => {
    const approved = { v1: { inr: 1000 } }
    expect(priceChangedTooMuch(approved, { v1: { inr: 1300 } })).toBe(false)
    expect(priceChangedTooMuch(approved, { v1: { inr: 1301 } })).toBe(true)
    expect(priceChangedTooMuch(approved, { v1: { inr: 690 } })).toBe(true)
    expect(priceChangedTooMuch(approved, { v1: { inr: 1000 }, v2: { inr: 500 } })).toBe(true)
    expect(priceChangedTooMuch(null, { v1: { inr: 5 } })).toBe(false)
  })
})

describe("seller notification templates", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { renderTemplate } = require("../notifications/templates") as typeof import("../notifications/templates")
  it("escapes what sellers typed", () => {
    const m = renderTemplate("seller-product-sent-back", { product_title: "<script>x</script>", reason: "a & b" })
    expect(m.html).not.toContain("<script>")
    expect(m.html).toContain("&lt;script&gt;")
    expect(m.text).toContain("Reason: a & b")
    expect(m.short.length).toBeLessThanOrEqual(480)
  })
})

describe("counter store", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { MemoryCounterStore, RedisCounterStore } = require("../counter-store") as typeof import("../counter-store")

  it("counts in a window, gives back and clears", async () => {
    const store = new MemoryCounterStore()
    expect((await store.hit("k", 60_000)).count).toBe(1)
    expect((await store.hit("k", 60_000)).count).toBe(2)
    await store.undo("k")
    expect((await store.hit("k", 60_000)).count).toBe(2)
    await store.clear("k")
    expect((await store.hit("k", 60_000)).count).toBe(1)
  })

  it("uses Valkey's atomic count, and falls back to memory if Valkey is down", async () => {
    const ok = { eval: jest.fn().mockResolvedValue([3, 59_000]), del: jest.fn() }
    const up = new RedisCounterStore(ok as never, new MemoryCounterStore())
    expect(await up.hit("k", 60_000)).toEqual({ count: 3, resetInMs: 59_000 })

    const down = { eval: jest.fn().mockRejectedValue(new Error("ECONNREFUSED")), del: jest.fn().mockRejectedValue(new Error("x")) }
    const store = new RedisCounterStore(down as never, new MemoryCounterStore())
    expect((await store.hit("k", 60_000)).count).toBe(1)
    expect((await store.hit("k", 60_000)).count).toBe(2)
  })
})

describe("product photos", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { sniffImage, toProductWebp, isImageUpload } = require("../product-images") as typeof import("../product-images")
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sharp = require("sharp") as typeof import("sharp")

  it("re-encodes to WebP, drops metadata and appended data, keeps size within 2000×2500", async () => {
    const jpg = await sharp({ create: { width: 3000, height: 3750, channels: 3, background: "#808080" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "SECRET-EXIF" } })
      .toBuffer()
    const out = await toProductWebp(Buffer.concat([jpg, Buffer.from("APPENDED")]))
    expect(sniffImage(out.buffer)).toBe("webp")
    expect([out.width, out.height]).toEqual([2000, 2500])
    expect(out.buffer.includes(Buffer.from("SECRET-EXIF"))).toBe(false)
    expect(out.buffer.includes(Buffer.from("APPENDED"))).toBe(false)
  })

  it("treats an SVG as an image to refuse", async () => {
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>")
    expect(isImageUpload("image/svg+xml", svg)).toBe(true)
    await expect(toProductWebp(svg)).rejects.toThrow("Upload a photo")
  })
})

describe("base prices", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { priceSnapshot } = require("../listing") as typeof import("../listing")
  it("ignores sale (price list) and rule prices", () => {
    const snap = priceSnapshot([
      {
        id: "v1",
        prices: [
          { amount: 2490, currency_code: "inr" },
          { amount: 1990, currency_code: "inr", price_list_id: "plist_1" },
          { amount: 2290, currency_code: "inr", rules_count: 1 },
        ],
      },
    ])
    expect(snap).toEqual({ v1: { inr: 2490 } })
  })
})
