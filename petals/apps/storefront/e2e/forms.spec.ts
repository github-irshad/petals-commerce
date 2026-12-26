import { SELLER_EMAIL } from "./env"
import { addToBag, codeFor, expect, newPhone, test } from "./helpers"

test("sign-in explains a wrong number and a wrong code", async ({ page }) => {
  await page.goto("/in/account")
  const phone = page.getByLabel("Mobile number")
  await page.getByRole("button", { name: "Send code" }).click()
  await expect(page.getByText("Enter a 10-digit Indian mobile number.")).toBeVisible()
  await phone.fill("12345")
  await page.getByRole("button", { name: "Send code" }).click()
  await expect(page.getByText("Enter a 10-digit Indian mobile number.")).toBeVisible()

  const number = newPhone()
  await phone.fill(number)
  await page.getByRole("button", { name: "Send code" }).click()
  const right = await codeFor(page.request, `subject:"${number}"`)
  await page.getByLabel("6-digit code").fill(right === "123456" ? "654321" : "123456")
  await page.getByRole("button", { name: /^Verify and continue/ }).click()
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible()
  await expect(page.getByLabel("Full name")).toHaveCount(0)
})

test("a wrong password doesn't open Seller Centre", async ({ page }) => {
  await page.goto("/in/seller/login")
  await page.getByLabel("Email").fill(SELLER_EMAIL)
  await page.getByLabel("Password", { exact: true }).fill("not-the-password")
  await page.getByRole("button", { name: "Sign in" }).click()
  await expect(page.getByText("That email and password don't match.")).toBeVisible()
  await page.goto("/in/seller/orders")
  await expect(page).toHaveURL(/\/seller\/login/)
})

test("search takes emojis, Malayalam, code and very long text", async ({ page }) => {
  for (const text of ["👗✨", "കസവ് മുണ്ട്", "<img src=x onerror=alert(1)>", "%' or 1=1 --", "a".repeat(1500)]) {
    const r = await page.goto(`/in/search?q=${encodeURIComponent(text)}`)
    expect(r?.status(), text.slice(0, 30)).toBeLessThan(400)
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible()
  }
})

test("adding to the bag on a slow connection happens once", async ({ page }) => {
  await page.goto("/in/products/sbm-demo-jute-shopper")
  // Server actions are POSTs to the page itself; hold them back as a weak phone signal would.
  await page.route("**/in/products/**", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 1000))
    await route.continue()
  })
  const add = page.getByRole("button", { name: /Add(ed)? to bag/ }).filter({ visible: true })
  await add.click()
  await expect(add).toBeDisabled()
  await expect(page.getByTestId("mini-bag-line")).toContainText("Qty 1", { timeout: 20_000 })
})

test("losing the connection keeps the shopper's bag and says what to do", async ({ page, context }) => {
  await page.goto("/in/products/sbm-demo-jute-shopper")
  await context.setOffline(true)
  await page.getByRole("button", { name: "Add to bag" }).filter({ visible: true }).click()
  await expect(page.getByText("We couldn't add this to your bag. Please try again.")).toBeVisible()
  await context.setOffline(false)
  await addToBag(page, "sbm-demo-jute-shopper")
})
