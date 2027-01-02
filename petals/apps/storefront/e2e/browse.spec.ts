import { addToBag, expect, test } from "./helpers"

test("the home page opens and leads to the shop", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.goto("/in/store")
  await expect(page.getByRole("link", { name: /Leather belt/ }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test("lists and search explain their order beside Sort by", async ({ page }) => {
  for (const path of ["/in/store", "/in/search?q=kurta"]) {
    await page.goto(path)
    await expect(page.getByLabel("Sort by")).toBeVisible()
    await page.getByRole("link", { name: "How products are ordered" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "How products are ordered" })).toBeVisible()
    await expect(page.getByText("Sellers can't pay for a higher place.")).toBeVisible()
  }
})

test("a click shows at once that the next page is loading (EC-338)", async ({ page }) => {
  await page.goto("/in/store")
  const line = page.getByTestId("page-loading")
  await expect(line).toHaveCount(0)
  // The shop's server takes a while to answer.
  await page.route((url) => url.searchParams.has("_rsc"), async (route) => {
    await new Promise((r) => setTimeout(r, 1500))
    await route.continue().catch(() => {})
  })
  await page.getByLabel("Sort by").selectOption("price_asc")
  await expect(line).toBeVisible({ timeout: 1000 })
  await page.waitForURL(/sort=price_asc/)
  await expect(line).toHaveCount(0)

  await page.getByRole("link", { name: /Leather belt/ }).first().click()
  await expect(line).toBeVisible({ timeout: 1000 })
  await expect(page.getByRole("heading", { level: 1, name: "Leather belt" })).toBeVisible()
  await expect(line).toHaveCount(0)
})

test("All products is one click away on a computer and a phone (EC-335)", async ({ page }) => {
  for (const width of [1280, 393]) {
    await page.setViewportSize({ width, height: 850 })
    await page.goto("/in")
    if (width < 1024) await page.getByRole("button", { name: "Menu", exact: true }).click()
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "All products" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Everything Mike picked" })).toBeVisible()
  }
})

test("the top bar opens a category's sub-categories with the keyboard (EC-334)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto("/in")
  const bar = page.getByRole("navigation", { name: "Main" })
  const arrow = bar.getByRole("button", { name: "Women categories" })
  await arrow.focus()
  await page.keyboard.press("Enter")
  await expect(arrow).toHaveAttribute("aria-expanded", "true")
  await page.keyboard.press("Escape")
  await expect(bar.getByRole("link", { name: "Bags" })).toHaveCount(0)
  await expect(arrow).toBeFocused()

  await bar.getByRole("link", { name: "Women", exact: true }).hover()
  await bar.getByRole("link", { name: "Bags" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Bags" })).toBeVisible()
  await expect(page.getByRole("link", { name: /leather tote/ })).toBeVisible()
})

test("Bags under Men opens the bags page with the Men filter on (EC-343)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/in")
  const bar = page.getByRole("navigation", { name: "Main" })
  await bar.getByRole("link", { name: "Men", exact: true }).hover()
  await bar.getByRole("link", { name: "Bags" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Bags" })).toBeVisible()
  const filter = page.getByRole("group", { name: "Suitable for" })
  await expect(filter.getByRole("button", { name: "Men", exact: true })).toHaveAttribute("aria-pressed", "true")
  const tote = page.getByRole("link", { name: /leather tote/ })
  await expect(page.getByRole("link", { name: /Jute shopper/ })).toBeVisible()
  await expect(tote).toHaveCount(0)
  // Without the filter, every bag.
  await filter.getByRole("button", { name: "Men", exact: true }).click()
  await expect(tote).toBeVisible()
})

test("the top bar never runs over the logo or the icons, however long the names are (EC-342)", async ({ page }) => {
  const overlaps = () =>
    page.evaluate(() => {
      const shown = (s: string) => Array.from(document.querySelectorAll(s)).filter((e) => e.checkVisibility({ checkVisibilityCSS: true })).map((e) => e.getBoundingClientRect())
      const others = shown('[data-testid="nav-store-link"], header a[aria-label="Search"]')
      return shown('nav[aria-label="Main"] a').filter((a) => others.some((b) => a.left < b.right && b.left < a.right)).length
    })
  await page.goto("/in")
  const names = page.getByRole("navigation", { name: "Main" }).getByRole("link")
  for (const width of [1024, 1280, 1366, 1440, 1728]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(names).toHaveText(["All products", "Women", "Men", "Hair and skin"])
    expect(await overlaps()).toBe(0)
  }
  // As if the shop had more and longer categories.
  await page.locator('nav[aria-label="Main"] a').evaluateAll((links) => links.slice(1).forEach((l) => (l.textContent = "Footwear, bags and accessories")))
  for (const width of [1728, 1366, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    await expect.poll(async () => [await overlaps(), (await names.count()) < 4]).toEqual([0, true])
    await expect(names.first()).toHaveText("All products")
  }
})

test("a tap outside closes the phone menu and opens nothing under it (EC-334)", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.goto("/in/store")
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  const menu = page.getByRole("navigation", { name: "Main" })
  await expect(menu.getByRole("list", { name: "Men", exact: true }).getByRole("link", { name: "Bags" })).toBeVisible()
  await page.mouse.click(410, 1100)
  await expect(menu).toHaveCount(0)
  await expect(page).toHaveURL(/\/in\/store$/)
})

test("a product shows a resized photo, its price and its sizes", async ({ page }) => {
  await page.goto("/in/products/sbm-demo-handloom-cotton-kurta")
  await expect(page.getByRole("heading", { level: 1, name: "Handloom cotton kurta" })).toBeVisible()
  await expect(page.getByText("₹2,100").filter({ visible: true }).first()).toBeVisible()
  const photo = page.locator('main img[src*="/_next/image"]').filter({ visible: true }).first()
  await expect.poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)

  await page.getByRole("button", { name: "Add to bag" }).filter({ visible: true }).click()
  await expect(page.getByText("Pick a size first.")).toBeVisible()
})

test("a product says what a return costs and how to pay", async ({ page }) => {
  await page.goto("/in/products/sbm-demo-handloom-cotton-kurta")
  await expect(page.getByText(/^Pay by UPI, card or net banking/)).toBeVisible()
  await page.locator("summary").filter({ hasText: /^Returns/ }).click()
  await expect(page.getByTestId("return-costs").getByText("If you change your mind")).toBeVisible()
  await expect(page.getByRole("link", { name: "Return policy and costs" })).toBeVisible()
})

test("the bag: add, change quantity, remove", async ({ page }) => {
  await addToBag(page, "sbm-demo-linen-overshirt", "Size M")
  await page.getByTestId("mini-bag-view").click()
  const row = page.getByTestId("product-row")
  await expect(row).toHaveCount(1)
  await expect(row).toContainText("Linen overshirt")
  await row.getByTestId("quantity-increase").filter({ visible: true }).click()
  await expect(row.getByTestId("product-quantity").filter({ visible: true })).toHaveText("2")
  await expect(page.getByTestId("cart-subtotal").filter({ visible: true }).first()).toContainText("6,980")
  await page.reload()
  await expect(row.getByTestId("product-quantity").filter({ visible: true })).toHaveText("2")
  await row.getByTestId("product-delete-button").filter({ visible: true }).click()
  await expect(page.getByText("Your bag is empty.")).toBeVisible()
})

test("an unknown page and an unknown product say so", async ({ page }) => {
  for (const path of ["/in/nothing-here", "/in/products/no-such-thing"]) {
    const r = await page.goto(path)
    expect(r?.status(), path).toBe(404)
    await expect(page.getByText("This page isn't here.")).toBeVisible()
  }
})
