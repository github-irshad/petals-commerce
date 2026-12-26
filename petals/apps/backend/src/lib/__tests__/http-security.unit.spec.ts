import { adminCsp, assertSafeConfig, configProblems, securityHeaders } from "../http-security"

const good = {
  NODE_ENV: "production",
  JWT_SECRET: "a".repeat(40),
  COOKIE_SECRET: "b".repeat(40),
  STORE_CORS: "https://selectedbymike.example",
  ADMIN_CORS: "https://admin.selectedbymike.example",
  AUTH_CORS: "https://selectedbymike.example, https://admin.selectedbymike.example",
} as NodeJS.ProcessEnv

describe("start-up settings check (#50)", () => {
  it("passes real settings, and leaves development and tests alone", () => {
    expect(configProblems(good)).toEqual([])
    expect(configProblems({ NODE_ENV: "development", JWT_SECRET: "supersecret" } as NodeJS.ProcessEnv)).toEqual([])
  })

  it("refuses the template's secrets, short ones and one secret for both, without printing them", () => {
    expect(() => assertSafeConfig({ ...good, JWT_SECRET: "supersecret" })).toThrow(/JWT_SECRET must be a random value/)
    expect(configProblems({ ...good, COOKIE_SECRET: "a".repeat(40) })).toEqual(["JWT_SECRET and COOKIE_SECRET must be different."])
    expect(configProblems({ ...good, COOKIE_SECRET: "hunter2" }).join()).not.toContain("hunter2")
    // An environment that forgot to say what it is counts as deployed.
    expect(configProblems({} as NodeJS.ProcessEnv).length).toBeGreaterThan(0)
  })

  it.each(["*", "", "/.*\\.example/", "http://selectedbymike.example", "https://selectedbymike.example/", "https://docs.medusajs.com", "https://ok.example,"])("refuses %p as an allowed origin", (o) => {
    expect(configProblems({ ...good, STORE_CORS: o })).toHaveLength(1)
  })

  it("allows a local production run", () => {
    expect(configProblems({ ...good, STORE_CORS: "http://localhost:8000" })).toEqual([])
  })
})

describe("security headers (#50)", () => {
  it("closes API answers fully and lets the admin load only its own files", () => {
    const api = securityHeaders("/store/products", good)
    expect(api).toMatchObject({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Strict-Transport-Security": "max-age=31536000" })
    expect(api["Content-Security-Policy"]).toContain("default-src 'none'")
    // Not the admin, though it starts the same.
    expect(securityHeaders("/apple", good)["Content-Security-Policy"]).toContain("default-src 'none'")
    const admin = securityHeaders("/app/orders", { ...good, MEDIA_STORAGE_PUBLIC_URL: "https://media.example/bucket" })["Content-Security-Policy"]
    expect(admin).toContain("script-src 'self';")
    expect(admin).toContain("img-src 'self' data: blob: https://media.example;")
    expect(admin).toContain("frame-ancestors 'none'")
  })

  it("sends no HSTS locally", () => {
    expect(securityHeaders("/", { NODE_ENV: "development" } as NodeJS.ProcessEnv)).not.toHaveProperty("Strict-Transport-Security")
    expect(adminCsp({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toContain("frame-ancestors 'none'")
  })
})
