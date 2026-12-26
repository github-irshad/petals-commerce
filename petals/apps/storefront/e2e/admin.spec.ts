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
