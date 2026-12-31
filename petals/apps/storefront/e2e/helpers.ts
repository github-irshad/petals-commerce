import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test"
import { MAIL, PASSWORD, SELLER_EMAIL } from "./env"

/** Each test is a visitor with its own IP address, as rate limits count by it (CLIENT_IP_HEADER in run.mjs). */
export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => {
    const n = () => Math.floor(Math.random() * 254) + 1
    await provide({ "x-e2e-visitor": `10.${n()}.${n()}.${n()}` })
  },
})
export { expect }

/** A new Indian mobile number each time: every number has its own code limits.
 * It starts with 91, which must not be taken for the country code. */
export const newPhone = () => `91${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`

/** The code in the newest email that has `text` in its subject or address (Mailpit catches them all). */
export async function codeFor(request: APIRequestContext, query: string): Promise<string> {
  let code = ""
  await expect(async () => {
    const r = await request.get(`${MAIL}/api/v1/search`, { params: { query, limit: 1 } })
    const { messages } = (await r.json()) as { messages: { Subject: string }[] }
    code = messages[0]?.Subject.match(/^\d{6}/)?.[0] ?? ""
    expect(code, `a code for ${query}`).toMatch(/^\d{6}$/)
  }).toPass({ timeout: 20_000 })
  return code
}

export async function addToBag(page: Page, handle: string, option?: string) {
  await page.goto(`/in/products/${handle}`)
  if (option) await page.getByRole("button", { name: option, exact: true }).click()
  await page.getByRole("button", { name: "Add to bag" }).filter({ visible: true }).click()
  await expect(page.getByTestId("mini-bag-line").first()).toBeVisible()
}

/** Enters number and code, and finishes sign-up for a new number. */
export async function signInWithCode(page: Page, phone: string, fullName: string) {
  await page.getByLabel("Mobile number").fill(phone)
  await page.getByRole("button", { name: "Send code" }).click()
  await expect(page.getByLabel("6-digit code")).toBeVisible()
  await page.getByLabel("6-digit code").fill(await codeFor(page.request, `subject:"${phone}"`))
  await page.getByRole("button", { name: /^Verify and continue/ }).click()
  await page.getByLabel("Full name").fill(fullName)
  await page.getByLabel(/18 or older/).check()
  await page.getByLabel(/I agree to the/).check()
  await page.getByRole("button", { name: "Create account" }).click()
}

export type Address = { first: string; phone: string; line1: string; city: string; pin: string; state: string }

/** From the bag to the payment step with cash on delivery chosen: only "Place order" is left. */
export async function readyToPlaceCodOrder(page: Page, phone: string, fullName: string, address: Address) {
  await page.goto("/in/checkout")
  await signInWithCode(page, phone, fullName)

  const form = page.getByTestId("address-form")
  await form.getByLabel("First name").fill(address.first)
  await form.getByLabel("Mobile number").fill(address.phone)
  await form.getByLabel("House, street and area").fill(address.line1)
  await form.getByLabel("City").fill(address.city)
  await form.getByLabel("PIN code").fill(address.pin)
  await form.getByLabel("State").selectOption({ label: address.state })
  await form.getByRole("button", { name: "Add address" }).click()

  await page.getByTestId("deliver-here").click()
  await page.getByTestId("continue-to-payment").click()
  await page.getByTestId("cod-method").getByRole("radio").check()
  const pay = page.getByTestId("pay-button").filter({ visible: true })
  await expect(pay).toHaveText(/Place order/)
  await expect(pay).toBeEnabled()
  return pay
}

/** From the bag to a placed cash on delivery order. */
export async function placeCodOrder(page: Page, phone: string, fullName: string, address: Address) {
  const pay = await readyToPlaceCodOrder(page, phone, fullName, address)
  await pay.click()
  await page.waitForURL(/\/order\/[^/]+\/confirmed/, { timeout: 30_000 })
}

export async function sellerSignIn(page: Page) {
  await page.goto("/in/seller/login")
  await page.getByLabel("Email").fill(SELLER_EMAIL)
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await page.getByRole("button", { name: "Sign in" }).click()
  await page.waitForURL(/\/seller\/dashboard/)
}
