import type { APIRequestContext } from "@playwright/test"
import { ADMIN, ADMIN_EMAIL, BACKEND, PASSWORD } from "./env"
import { codeFor, expect, test } from "./helpers"

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n")

/** A seller who signed up and sent a complete application, through the same API as the sign-up pages. */
async function apply(request: APIRequestContext, name: string, email: string, pan: string) {
  let headers = {}
  const post = async (path: string, data: object) => {
    const r = await request.post(`${BACKEND}${path}`, { data, headers })
    expect(r.ok(), `${path}: ${r.status()} ${await r.text()}`).toBe(true)
    return r.json()
  }
  const as = (r: { token: string }) => (headers = { authorization: `Bearer ${r.token}` })
  as(await post("/auth/seller_user/emailpass/register", { email, password: PASSWORD }))
  await post("/seller/v1/register", { name: "Anu Thomas", phone: "9847012345", display_name: name })
  as(await post("/auth/seller_user/emailpass", { email, password: PASSWORD }))
  await post("/seller/v1/email/send-code", {})
  await post("/seller/v1/email/verify", { code: await codeFor(request, `to:"${email}"`) })
  await post("/seller/v1/onboarding/business", { business_type: "private_limited", legal_name: `${name} Private Limited`, display_name: name, gstin: `32${pan}1Z5`, pan, city: "Kochi", state: "KL" })
  await post("/seller/v1/onboarding/pickup-address", { pickup: { contact_name: "Anu Thomas", phone: "9847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" } })
  await post("/seller/v1/onboarding/bank", { account_holder: name, account_number: "123456789012", confirm_account_number: "123456789012", ifsc: "SBIN0001234" })
  await post("/seller/v1/onboarding/documents/profile", { selling_categories: ["womens-wear"], sells_other_brands: false, grievance_contact: { name: "Anu", phone: "9847012345", email } })
  for (const type of ["gst_certificate", "pan_card", "cancelled_cheque"]) {
    const r = await request.post(`${BACKEND}/seller/v1/onboarding/documents`, { headers, multipart: { type, file: { name: `${type}.pdf`, mimeType: "application/pdf", buffer: PDF } } })
    expect(r.ok(), `${type}: ${r.status()}`).toBe(true)
  }
  const { agreement } = await (await request.get(`${BACKEND}/seller/v1/agreement`, { headers })).json()
  await post("/seller/v1/agreement/accept", { version: agreement.version, signed_name: "Anu Thomas", agree: true })
}

test("the team checks a seller's application and approves it", async ({ page, playwright, browser }) => {
  test.setTimeout(120_000)
  const n = Date.now().toString().slice(-6)
  const [name, email] = [`Kochi Looms ${n}`, `applicant${n}@e2e.test`]
  const request = await playwright.request.newContext()
  await apply(request, name, email, `AAACK${n.slice(-4)}F`)
  await request.dispose()

  await page.goto(`${ADMIN}/app/login`)
  await page.getByPlaceholder("Email").fill(ADMIN_EMAIL)
  await page.getByPlaceholder("Password").fill(PASSWORD)
  await page.getByRole("button", { name: /Continue/ }).click()
  await page.waitForURL(/\/app\/(?!login)/)

  await page.goto(`${ADMIN}/app/seller-applications`)
  await page.getByText(name).first().click()
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible()
  const approve = page.getByRole("button", { name: "Approve", exact: true })
  await expect(approve).toBeDisabled()
  const verify = page.getByRole("button", { name: "Mark verified" })
  for (let left = await verify.count(); left > 0; left--) {
    await verify.first().click()
    await expect(verify).toHaveCount(left - 1)
  }
  await approve.click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click()
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible()

  // The new seller can now open Seller Centre.
  const context = await browser.newContext()
  const seller = await context.newPage()
  await seller.goto("/in/seller/login")
  await seller.getByLabel("Email").fill(email)
  await seller.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await seller.getByRole("button", { name: "Sign in" }).click()
  await seller.waitForURL(/\/seller\/dashboard/)
  await context.close()
})

test("the team changes who an accessory is suitable for, and its other details stay (EC-345)", async ({ page }) => {
  await page.goto(`${ADMIN}/app/login`)
  await page.getByPlaceholder("Email").fill(ADMIN_EMAIL)
  await page.getByPlaceholder("Password").fill(PASSWORD)
  await page.getByRole("button", { name: /Continue/ }).click()
  await page.waitForURL(/\/app\/(?!login)/)

  const find = async (q: string) => (await (await page.request.get(`${ADMIN}/admin/products?q=${encodeURIComponent(q)}&fields=id`)).json()).products[0].id as string
  const details = async (id: string) => (await (await page.request.get(`${ADMIN}/admin/v1/products/${id}/attributes`)).json()).attributes as { code: string; value: unknown }[]
  const belt = await find("Leather belt")
  const before = await details(belt)

  await page.goto(`${ADMIN}/app/products/${belt}`)
  const save = page.getByRole("heading", { name: "Suitable for" }).locator("..").getByRole("button", { name: "Save" })
  const women = page.getByRole("checkbox", { name: "Women", exact: true })
  const men = page.getByRole("checkbox", { name: "Men", exact: true })
  await expect(men).toBeChecked()
  await expect(save).toBeDisabled()
  await women.click()
  await men.click()
  await expect(page.getByText("Choose at least one.")).toBeVisible()
  await expect(save).toBeDisabled()
  await women.click()
  await save.click()
  await expect(page.getByText(/^Suitable for Women\./).first()).toBeVisible()
  expect(await details(belt)).toEqual(before.map((a) => (a.code === "suitable_for" ? { ...a, value: ["Women"] } : a)))

  await men.click()
  await save.click()
  await expect(page.getByText(/^Suitable for Women and Men\./).first()).toBeVisible()
  expect(await details(belt)).toEqual(before)

  // Hair oil has no such field.
  await page.goto(`${ADMIN}/app/products/${await find("hair oil")}`)
  await expect(page.getByRole("heading", { name: "Brand", exact: true })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Suitable for" })).toHaveCount(0)
})

test("Medusa's Categories page shows each level further to the right (EC-346), and Shop categories has a switch for each side (EC-348)", async ({ page }) => {
  await page.goto(`${ADMIN}/app/login`)
  await page.getByPlaceholder("Email").fill(ADMIN_EMAIL)
  await page.getByPlaceholder("Password").fill(PASSWORD)
  await page.getByRole("button", { name: /Continue/ }).click()
  await page.waitForURL(/\/app\/(?!login)/)

  await page.goto(`${ADMIN}/app/categories`)
  const row = (handle: string) => page.getByRole("row").filter({ has: page.getByText(`/${handle}`, { exact: true }) })
  await row("womens-wear").getByRole("button").first().click()
  await row("womens-ethnic-wear").getByRole("button").first().click()
  const left = async (handle: string, name: string) => (await row(handle).getByText(name, { exact: true }).boundingBox())!.x
  const [main, sub, deeper] = [await left("womens-wear", "Women"), await left("womens-ethnic-wear", "Ethnic wear"), await left("fabrics", "Fabrics")]
  expect(sub - main).toBeGreaterThan(20)
  expect(deeper - sub).toBeGreaterThan(20)

  await page.goto(`${ADMIN}/app/shop-categories`)
  await expect(page.getByRole("switch", { name: "Show Women: Accessories in the shop" })).toBeChecked()
  await expect(page.getByRole("switch", { name: "Show Men: Accessories in the shop" })).toBeChecked()
})
