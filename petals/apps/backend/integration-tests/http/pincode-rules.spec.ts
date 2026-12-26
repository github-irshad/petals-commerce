import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { DEFAULT_SHIPPING_RULES } from "../../src/lib/delivery/rules"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"
import { SBM_BRAND_CONFIG } from "../../src/lib/sbm-channel"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const COURIER = { courier_name: "Delhivery Surface", tracking_url: "https://track.example.com/x" }

// Cash on delivery and couriers by PIN code, and where parcels come back from (#117).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let signUp: (phone: string) => Promise<Who>
    let admin: Who
    let brandId: string
    let awb = 1000

    beforeEach(async () => {
      stubRazorpay()
      shop = await setUpShop(getContainer(), [["blr", "Saree", 2000]])
      codes = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
      admin = await adminHeaders(getContainer())
      brandId = (await (getContainer().resolve(BRAND_CONFIG_MODULE) as any).listBrandConfigs({ handle: SBM_BRAND_CONFIG.handle }))[0].id
    })
    afterEach(() => jest.restoreAllMocks())

    const saveRules = (extra: Row) => api.post(`/admin/v1/brand-configs/${brandId}`, { shipping_rules: { ...DEFAULT_SHIPPING_RULES, ...extra } }, admin)
    const order = async (who: Who, method: "online" | "cod" = "online") => (await placeOrder(api, getContainer(), shop, ["Saree"], who, method)).group.allocations[0].order_id
    const ship = (id: string, extra: Row = {}) => api.post(`/admin/v1/packages/${id}/shipment`, { ...COURIER, awb: `DL${awb++}`, ...extra }, admin).catch(fail)
    const step = (id: string, body: Row) => api.post(`/admin/v1/packages/${id}/shipment/events`, body, admin)
    const sendBack = async (id: string, ndr_reason: string) => {
      await step(id, { step: "out_for_delivery" })
      await step(id, { step: "delivery_attempted", ndr_reason })
      await step(id, { step: "rto_initiated" })
    }
    const report = async () => (await api.get(`/admin/v1/brand-configs/${brandId}/pincodes`, admin)).data as Row

    it("takes cash on delivery off the payment step at a blocked PIN code, prepaid still works", async () => {
      const asha = await signUp("9811111111")
      await saveRules({ cod_blocked_pincodes: ["560034"] })
      await expect(order(asha, "cod")).rejects.toMatchObject({ response: { status: 400 } })
      // The bag from that try is still open: the payment step says why.
      const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, asha)
      const cart = data.cart.id
      await api.post(`/store/carts/${cart}/line-items`, { variant_id: shop.variants.Saree, quantity: 1 }, asha)
      const at = (postal_code: string) => api.post(`/store/carts/${cart}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code, country_code: "in", phone: "9800000000" } }, asha)
      const codes = async () => (await api.get(`/store/v1/carts/${cart}/cod`, asha)).data.cod.reasons.map((r: Row) => r.code)
      await at("560034")
      expect(await codes()).toContain("pincode")
      await at("560035")
      expect(await codes()).not.toContain("pincode")
      expect(await order(asha)).toMatch(/^order_/)
    })

    it("stops our team booking an avoided courier, unless it already has the parcel", async () => {
      const id = await order(await signUp("9822222222"))
      await saveRules({ avoid_couriers: [{ pincode: "5600", courier: "Delhivery" }] })
      const panel = (await api.get(`/admin/v1/packages/${id}/shipment`, admin)).data.shipment
      expect(panel).toMatchObject({ pincode: "560034", avoid_couriers: [{ courier: "Delhivery", why: "team" }] })
      const refused = await ship(id)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/Delhivery is avoided at 560034/)
      expect((await ship(id, { ignore_courier_rule: false })).status).toBe(400)
      expect((await ship(id, { ignore_courier_rule: true })).status).toBe(200)
    })

    it("avoids a courier that keeps refusing the door, and counts returned parcels by PIN code", async () => {
      const asha = await signUp("9833333333")
      const [first, second, third, fourth] = [await order(asha), await order(asha), await order(asha), await order(asha)]
      for (const id of [first, second]) {
        expect((await ship(id)).status).toBe(200)
        await sendBack(id, "courier_refused")
      }
      expect((await ship(third)).data.message).toMatch(/keeps refusing/)
      expect((await ship(third, { courier_name: "Blue Dart" })).status).toBe(200)
      await sendBack(third, "not_home")
      expect((await ship(fourth, { courier_name: "Blue Dart" })).status).toBe(200)
      await step(fourth, { step: "out_for_delivery" })
      await step(fourth, { step: "delivered" })

      // The courier's refusals count against the courier, not the PIN code.
      const r = await report()
      expect(r.pincodes).toEqual([{ pincode: "560034", finished: 2, returned: 1, cod_finished: 0, cod_returned: 0, rto_rate: 0.5, flagged: false }])
      expect(r.count).toBe(1)
      expect(r.couriers).toEqual([{ pincode: "560034", courier: "Delhivery Surface", refusals: 2, avoided: true }])

      expect((await api.get(`/admin/v1/brand-configs/${brandId}/pincodes`, asha).catch(fail)).status).toBe(401)
      expect((await api.get("/admin/v1/brand-configs/nope/pincodes", admin).catch(fail)).status).toBe(404)
      expect((await api.get(`/admin/v1/brand-configs/${brandId}/pincodes?limit=500`, admin).catch(fail)).status).toBe(400)
    })
  },
})
