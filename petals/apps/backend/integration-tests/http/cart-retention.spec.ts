import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { CART_RETENTION, deleteAbandonedCarts, deleteCartsWithAddresses } from "../../src/lib/cart-retention"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { eraseShopperAccountWorkflow } from "../../src/workflows/erase-shopper-account"

jest.setTimeout(3 * 60 * 1000)

type Row = Record<string, any>
const DAY = 86_400_000

// Bag retention (board #80): abandoned bags and their addresses go; bags with orders or payments stay.
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const now = new Date()
    const ago = (days: number) => new Date(now.getTime() - days * DAY)
    const sql = () => getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
    const carts = () => getContainer().resolve(Modules.CART)

    // A bag with both addresses and one line, last touched `days` ago.
    async function bag(days: number, extra: Record<string, unknown> = {}) {
      const c = (await carts().createCarts({
        currency_code: "inr",
        email: "asha@example.com",
        shipping_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", postal_code: "560034", country_code: "in", phone: "9800000000" },
        billing_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", postal_code: "560034", country_code: "in" },
        items: [{ title: "Saree", quantity: 1, unit_price: 2000 }],
        ...extra,
      } as never)) as unknown as Row
      await age(c.id, days)
      return { id: c.id as string, addresses: [c.shipping_address_id, c.billing_address_id] as string[] }
    }
    async function age(cartId: string, days: number) {
      await sql().raw("update cart set updated_at = ? where id = ?", [ago(days), cartId])
      await sql().raw("update cart_line_item set updated_at = ? where cart_id = ?", [ago(days), cartId])
    }
    async function pay(cartId: string, status: "pending" | "authorized", days: number) {
      const payments = getContainer().resolve(Modules.PAYMENT)
      const [pc] = await payments.createPaymentCollections([{ currency_code: "inr", amount: 2000 }])
      await getContainer().resolve(ContainerRegistrationKeys.LINK).create({ [Modules.CART]: { cart_id: cartId }, [Modules.PAYMENT]: { payment_collection_id: pc.id } })
      const s = await payments.createPaymentSession(pc.id, { provider_id: "pp_system_default", amount: 2000, currency_code: "inr", data: {} })
      await sql().raw("update payment_session set status = ?, updated_at = ? where id = ?", [status, ago(days), s.id])
      return { pc: pc.id as string, session: s.id as string }
    }
    const exists = async (id: string) => (await carts().listCarts({ id }, { withDeleted: true } as never)).length === 1
    const addressesLeft = async (ids: string[]) => (await carts().listAddresses({ id: ids } as never, { withDeleted: true } as never)).length

    it("deletes guests' bags after 30 days and account bags after 90, with their addresses", async () => {
      const customers = getContainer().resolve(Modules.CUSTOMER)
      const [member, guestCustomer] = await customers.createCustomers([{ email: "m@example.com", has_account: true }, { email: "g@example.com", has_account: false }])
      const oldGuest = await bag(31)
      const freshGuest = await bag(10)
      const guestWithCustomer = await bag(31, { customer_id: guestCustomer.id })
      const member40 = await bag(40, { customer_id: member.id })
      const member91 = await bag(91, { customer_id: member.id })
      // An old bag with a line added yesterday is active.
      const touched = await bag(60)
      await sql().raw("update cart_line_item set updated_at = ? where cart_id = ?", [ago(1), touched.id])

      const r = await deleteAbandonedCarts(getContainer(), { now })
      expect(r).toMatchObject({ deleted: 3, hit_cap: false })
      expect(await exists(oldGuest.id)).toBe(false)
      expect(await exists(guestWithCustomer.id)).toBe(false)
      expect(await exists(member91.id)).toBe(false)
      expect(await exists(freshGuest.id)).toBe(true)
      expect(await exists(member40.id)).toBe(true)
      expect(await exists(touched.id)).toBe(true)
      expect(await addressesLeft([...oldGuest.addresses, ...guestWithCustomer.addresses, ...member91.addresses])).toBe(0)
      expect(await addressesLeft(freshGuest.addresses)).toBe(2)
      // Again: nothing more to do.
      expect((await deleteAbandonedCarts(getContainer(), { now })).deleted).toBe(0)
    })

    it("keeps bags with orders and payments, and lets pending sessions go only after the payment checks' window", async () => {
      const completed = await bag(40)
      await sql().raw("update cart set completed_at = ? where id = ?", [ago(40), completed.id])
      const grouped = await bag(40)
      await (getContainer().resolve(ORDER_GROUP_MODULE) as any).createOrderGroups({ cart_id: grouped.id, checkout_order_id: "order_RET1", currency_code: "inr", total: 2000 })
      const authorized = await bag(40)
      await pay(authorized.id, "authorized", 40)
      const pendingRecent = await bag(40)
      await pay(pendingRecent.id, "pending", 2)
      const pendingOld = await bag(40)
      await pay(pendingOld.id, "pending", 20)
      const paid = await bag(40)
      const p = await pay(paid.id, "pending", 20)
      await getContainer().resolve(Modules.PAYMENT).authorizePaymentSession(p.session, {})

      const r = await deleteAbandonedCarts(getContainer(), { now })
      expect(await exists(pendingOld.id)).toBe(false)
      for (const kept of [completed, grouped, authorized, pendingRecent, paid]) expect(await exists(kept.id)).toBe(true)
      // The completed bag is never even listed; the grouped one is kept as having an order.
      expect(r).toMatchObject({ deleted: 1, kept_order: 1, kept_paid: 1 })
      expect(r.kept_payment).toBe(2)
    })

    it("walks past kept bags, counts the cap in deletions and reports reaching it", async () => {
      const rules = { ...CART_RETENTION, page_size: 2 }
      const kept = [await bag(50), await bag(49), await bag(48)]
      for (const k of kept) await pay(k.id, "authorized", 50)
      const a = await bag(40)
      const b = await bag(39)
      const capped = await deleteAbandonedCarts(getContainer(), { now, rules: { ...rules, max_deletions: 1 } })
      expect(capped).toMatchObject({ deleted: 1, hit_cap: true, kept_payment: 3 })
      expect(await exists(a.id)).toBe(false)
      expect(await exists(b.id)).toBe(true)
      const rest = await deleteAbandonedCarts(getContainer(), { now, rules })
      expect(rest).toMatchObject({ deleted: 1, hit_cap: false })
      expect(await exists(b.id)).toBe(false)
    })

    it("keeps a bag whose lock is held (checkout in progress) and re-checks it under the lock", async () => {
      const busy = await bag(40)
      const locking = getContainer().resolve(Modules.LOCKING)
      let release!: () => void
      const held = locking.execute(busy.id, () => new Promise<void>((res) => (release = res)), { timeout: 5 })
      await new Promise((r) => setTimeout(r, 200))
      const r = await deleteAbandonedCarts(getContainer(), { now, rules: { ...CART_RETENTION, lock_timeout_seconds: 1 } })
      expect(r).toMatchObject({ deleted: 0, kept_locked: 1 })
      expect(await exists(busy.id)).toBe(true)
      release()
      await held
    })

    it("cleans up addresses left behind by bags deleted before, but never one a bag still uses", async () => {
      const live = await bag(1)
      const [orphan] = await carts().createAddresses([{ first_name: "Old", address_1: "9 Lane", city: "Kochi", country_code: "in" }] as never)
      // The live bag's addresses are older, so they come first: they must not use up the limit.
      await sql().raw("update cart_address set created_at = ? where id = any(?)", [ago(50), live.addresses])
      await sql().raw("update cart_address set created_at = ? where id = ?", [ago(40), orphan.id])
      const r = await deleteAbandonedCarts(getContainer(), { now, rules: { ...CART_RETENTION, orphan_addresses_per_run: 1 } })
      expect(r.orphan_addresses_deleted).toBe(1)
      expect(await addressesLeft([orphan.id])).toBe(0)
      expect(await addressesLeft(live.addresses)).toBe(2)
    })

    it("erasing an account deletes its bags' addresses even when a first attempt fails part-way", async () => {
      const container = getContainer()
      const [c] = await container.resolve(Modules.CUSTOMER).createCustomers([{ email: "erase@example.com", has_account: true }])
      const mine = await bag(1, { customer_id: c.id })
      // A first attempt fails between the two deletes (the shared helper erasure and retention use).
      const failing = { deleteAddresses: (ids: string[]) => carts().deleteAddresses(ids), deleteCarts: async () => Promise.reject(new Error("database went away")) }
      await expect(deleteCartsWithAddresses(failing, [mine.id], mine.addresses)).rejects.toThrow()
      // Addresses go first; the bag is still there for the retry.
      expect(await addressesLeft(mine.addresses)).toBe(0)
      expect(await exists(mine.id)).toBe(true)
      // The retry (erasure run again) finishes the job.
      await eraseShopperAccountWorkflow(container).run({ input: { customer_id: c.id } })
      expect(await exists(mine.id)).toBe(false)
      expect(await addressesLeft(mine.addresses)).toBe(0)
    })
  },
})
