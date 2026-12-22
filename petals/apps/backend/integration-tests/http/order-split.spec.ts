import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { groupPlacedOrder, groupUngroupedOrders } from "../../src/lib/order-group/run"

jest.setTimeout(3 * 60 * 1000)

type Row = Record<string, any>

// One order per seller, grouped under one checkout (ADR-004, ADR-007, #209).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let sellers: Record<string, string>
    let variants: Record<string, string>

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmDeliveryRules({ container } as never)
      await sbmDeliveryOption({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      regionId = (await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })).data[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id

      const sellerModule = container.resolve(SELLER_MODULE) as any
      const mk = async (handle: string, state: string, pincode: string) => {
        const s = await sellerModule.createSellers({ handle, display_name: handle, status: "approved", city: "x", state })
        await sellerModule.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "A", phone: "+919800000000", address_1: "1 Road", city: "x", state, pincode })
        return s.id as string
      }
      sellers = { blr: await mk("blr-looms", "KA", "560001"), kochi: await mk("kochi-craft", "KL", "682001") }

      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      variants = {}
      for (const [seller, title, price] of [[sellers.blr, "Saree", 2000], [sellers.blr, "Stole", 500], [sellers.kochi, "Mundu", 1500]] as const) {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: seller },
            products: [{ title, status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 400, manage_inventory: true, prices: [{ currency_code: "inr", amount: price }] }], sales_channels: [{ id: channel }] }],
          },
        })
        const v = result[0].variants[0].id
        variants[title] = v
        const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: v } })
        await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id, stocked_quantity: 1 }] } })
      }
    })

    async function place(lines: string[]) {
      const { data } = await api.post("/store/carts", { region_id: regionId, email: "asha@example.com" }, store)
      const cartId = data.cart.id as string
      for (const v of lines) await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variants[v], quantity: 1 }, store)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, store)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, store)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, store)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, store)
      await api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" }, store)
      const { data: done } = await api.post(`/store/carts/${cartId}/complete`, {}, store)
      expect(done.type).toBe("order")
      return { cartId, orderId: done.order.id as string }
    }

    // The split runs on order.placed; wait for it.
    async function groupFor(cartId: string) {
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      for (let i = 0; i < 40; i++) {
        const [g] = await groups.listOrderGroups({ cart_id: cartId }, { relations: ["allocations"] })
        if (g) return g
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("no order group")
    }

    const query = () => getContainer().resolve(ContainerRegistrationKeys.QUERY)
    const orderRows = async (ids: string[]) =>
      (await query().graph({ entity: "order", fields: ["id", "status", "total", "metadata", "seller.id", "items.id", "items.title", "shipping_methods.amount", "shipping_methods.tax_lines.code", "shipping_methods.tax_lines.rate", "items.tax_lines.code"], filters: { id: ids } })).data as Row[]

    it("splits a two-seller bag into one order per seller, sharing the payment and moving the stock holds", async () => {
      const { cartId, orderId } = await place(["Saree", "Stole", "Mundu"])
      const group = await groupFor(cartId)
      expect(group.display_id).toEqual(expect.any(Number))
      expect(group.checkout_order_id).toBe(orderId)

      const children = group.allocations.map((a: Row) => a.order_id)
      expect(children).toHaveLength(2)
      expect(children).not.toContain(orderId)
      const rows = await orderRows(children)
      const blr = rows.find((o) => o.seller?.id === sellers.blr)!
      const kochi = rows.find((o) => o.seller?.id === sellers.kochi)!
      expect(blr.items.map((i: Row) => i.title).sort()).toEqual(["Saree", "Stole"])
      expect(kochi.items.map((i: Row) => i.title)).toEqual(["Mundu"])

      // Delivery by each package (Bengaluru: BLR local 800 g = 40 + 15, Kochi national 400 g = 70), GST by each seller's state.
      expect(Number(blr.shipping_methods[0].amount)).toBe(55)
      expect(Number(kochi.shipping_methods[0].amount)).toBe(70)
      expect(blr.shipping_methods[0].tax_lines.map((t: Row) => t.code).sort()).toEqual(["CGST", "SGST"])
      expect(kochi.shipping_methods[0].tax_lines.map((t: Row) => t.code)).toEqual(["IGST"])
      expect(kochi.items[0].tax_lines.map((t: Row) => t.code)).toEqual(["IGST"])

      // The payment is shared out exactly; each seller order's total is its share.
      const [checkout] = await orderRows([orderId])
      expect(Number(group.total)).toBe(Number(checkout.total))
      const sum = group.allocations.reduce((a: number, x: Row) => a + Number(x.amount), 0)
      expect(sum).toBeCloseTo(Number(checkout.total), 2)
      expect(Number(blr.total) + Number(kochi.total)).toBeCloseTo(Number(checkout.total), 2)

      // The placed order stays as the checkout record, archived.
      expect(checkout).toMatchObject({ status: "archived", metadata: expect.objectContaining({ sbm_checkout: true }) })

      // Stock holds now sit on the seller orders' lines.
      const holds = await getContainer().resolve(Modules.INVENTORY).listReservationItems({})
      const childLines = [...blr.items, ...kochi.items].map((i: Row) => i.id).sort()
      expect(holds.map((h) => h.line_item_id).sort()).toEqual(childLines)

      // Running it again does nothing.
      expect(await groupPlacedOrder(getContainer(), orderId)).toBe(false)
      expect(await groupUngroupedOrders(getContainer(), { minAgeMinutes: 0 })).toBe(0)
      expect(await (getContainer().resolve(ORDER_GROUP_MODULE) as any).listOrderGroups({ cart_id: cartId })).toHaveLength(1)
    })

    it("keeps a one-seller bag as a single order, grouped and linked to its seller", async () => {
      const { cartId, orderId } = await place(["Mundu"])
      const group = await groupFor(cartId)
      expect(group.allocations.map((a: Row) => [a.order_id, a.seller_id])).toEqual([[orderId, sellers.kochi]])
      const [order] = await orderRows([orderId])
      expect(order.status).toBe("pending")
      expect(order.seller?.id).toBe(sellers.kochi)
      expect(Number(group.allocations[0].amount)).toBe(Number(order.total))
    })

    it("groups orders the event missed, once", async () => {
      const { cartId, orderId } = await place(["Saree", "Mundu"])
      await groupFor(cartId)
      // Simulate a lost event: undo the group, then let the safety net find the order.
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      const [g] = await groups.listOrderGroups({ cart_id: cartId })
      const { undoOrderGroup } = await import("../../src/lib/order-group/place")
      const links = (await query().graph({ entity: "order_group", fields: ["orders.id"], filters: { id: g.id } })).data[0].orders.map((o: Row) => o.id)
      const { data: kids } = await query().graph({ entity: "order", fields: ["id", "seller.id", "items.id"], filters: { id: links } })
      const holds = await getContainer().resolve(Modules.INVENTORY).listReservationItems({})
      await undoOrderGroup(getContainer(), {
        group_id: g.id,
        seller_order_ids: links,
        links: (kids as Row[]).flatMap((k) => [
          { [SELLER_MODULE]: { seller_id: k.seller.id }, [Modules.ORDER]: { order_id: k.id } },
          { [ORDER_GROUP_MODULE]: { order_group_id: g.id }, [Modules.ORDER]: { order_id: k.id } },
        ]),
        checkout_order: { id: orderId, status: "pending", metadata: null },
        moved_reservations: { from: (await query().graph({ entity: "order", fields: ["items.id"], filters: { id: orderId } })).data[0].items.map((i: Row) => i.id), to: holds.map((h) => h.line_item_id as string) },
      })
      expect(await groups.listOrderGroups({ cart_id: cartId })).toHaveLength(0)
      // Back to the placed order's own stock holds.
      const back = await getContainer().resolve(Modules.INVENTORY).listReservationItems({})
      const placedLines = (await query().graph({ entity: "order", fields: ["items.id"], filters: { id: orderId } })).data[0].items.map((i: Row) => i.id).sort()
      expect(back.map((h) => h.line_item_id).sort()).toEqual(placedLines)

      expect(await groupUngroupedOrders(getContainer(), { minAgeMinutes: 0 })).toBe(1)
      expect(await groups.listOrderGroups({ cart_id: cartId })).toHaveLength(1)
      expect(await groupUngroupedOrders(getContainer(), { minAgeMinutes: 0 })).toBe(0)
    })
  },
})
