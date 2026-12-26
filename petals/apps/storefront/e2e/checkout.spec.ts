import { addToBag, expect, newPhone, placeCodOrder, sellerSignIn, test } from "./helpers"

test("a new shopper orders by cash on delivery and the seller accepts it", async ({ page, browser }) => {
  test.setTimeout(120_000)
  const phone = newPhone()
  // A name only this order has, in Malayalam with an emoji: the seller must see it as typed.
  const first = `ആശ 🌸 ${phone.slice(-5)}`
  await addToBag(page, "sbm-demo-leather-belt", "Colour Tan")
  await placeCodOrder(page, phone, `${first} K`, { first, phone, line1: "2 Church Street, മൂന്നാം നില", city: "Bengaluru", pin: "560034", state: "Karnataka" })
  await expect(page.getByRole("main")).toContainText("Leather belt")

  await page.goto("/in/cart")
  await expect(page.getByText("Your bag is empty.")).toBeVisible()
  await page.goto("/in/account/orders")
  await expect(page.getByRole("main")).toContainText("Leather belt")

  const seller = await browser.newContext()
  const desk = await seller.newPage()
  await sellerSignIn(desk)
  await desk.goto("/in/seller/orders")
  const card = desk.getByRole("article").filter({ hasText: first })
  await expect(card).toContainText("Leather belt")
  await card.getByRole("button", { name: "Accept" }).click()
  await expect(desk.getByText("Order accepted. Find it under To pack.")).toBeVisible()
  await expect(card).toHaveCount(0)
  await seller.close()

  await page.reload()
  await expect(page.getByRole("main")).toContainText("Seller is packing")
})
