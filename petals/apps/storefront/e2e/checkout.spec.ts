import { BACKEND, STORE_KEY } from "./env"
import { addToBag, expect, newPhone, placeCodOrder, readyToPlaceCodOrder, sellerSignIn, test } from "./helpers"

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

test("a bag whose order was placed without the browser is dropped, and shopping goes on", async ({ page, request }) => {
  test.setTimeout(120_000)
  const phone = newPhone()
  await addToBag(page, "sbm-demo-leather-belt", "Colour Tan")
  await readyToPlaceCodOrder(page, phone, "Asha K", { first: "Asha", phone, line1: "2 Church Street", city: "Bengaluru", pin: "560034", state: "Karnataka" })

  // As Razorpay's webhook does after the tab is closed: the backend places the order and the browser hears nothing.
  const bag = (await page.context().cookies()).find((c) => c.name === "_medusa_cart_id")!.value
  const placed = await request.post(`${BACKEND}/store/carts/${bag}/complete`, { headers: { "x-publishable-api-key": STORE_KEY }, data: {} })
  const { type, order } = (await placed.json()) as { type: string; order: { id: string } }
  expect(type).toBe("order")

  await page.goto("/in/cart")
  await expect(page.getByText("Your bag is empty.")).toBeVisible()
  await page.goto("/in/checkout")
  await page.waitForURL(new RegExp(`/order/${order.id}/confirmed`))

  await addToBag(page, "sbm-demo-leather-belt", "Colour Tan")
  await expect(page.getByTestId("mini-bag-line")).toHaveCount(1)
  const now = (await page.context().cookies()).find((c) => c.name === "_medusa_cart_id")!.value
  expect(now).not.toBe(bag)
})
