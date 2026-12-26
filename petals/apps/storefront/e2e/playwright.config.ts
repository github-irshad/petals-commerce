import { defineConfig, devices } from "@playwright/test"
import { SHOP } from "./env"

/** Started by run.mjs, which builds and starts the shop and the backend first. */
export default defineConfig({
  testDir: ".",
  outputDir: ".results/tests",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  fullyParallel: true,
  reporter: [["list"], ["html", { outputFolder: ".results/report", open: "never" }]],
  use: { baseURL: SHOP, actionTimeout: 15_000, locale: "en-IN", timezoneId: "Asia/Kolkata", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    // Most shoppers are on a phone; Seller Centre and admin are checked on a computer.
    { name: "phone", use: { ...devices["Pixel 7"] }, testIgnore: /admin\.spec/ },
    { name: "computer", use: { ...devices["Desktop Chrome"] }, testMatch: /(admin|browse)\.spec/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testMatch: /(browse|checkout)\.spec/ },
  ],
})
