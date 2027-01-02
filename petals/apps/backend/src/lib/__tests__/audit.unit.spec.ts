import { EventEmitter } from "node:events"
import { auditAdminActions } from "../audit/context"
import { describeAdminAction, isAudited } from "../audit/admin-action"
import { changedSettings } from "../audit/change"
import { diffPrices, planPrices, seenPrice } from "../audit/prices"
import { auditFilters, AuditEventsQuery } from "../audit/view"

describe("admin actions in the audit trail (#49)", () => {
  const sel = "sel_01M9K4DM12DBVFQXJQNVH6FJSF"

  it("skips reads and the admin's own layout", () => {
    expect(isAudited("GET", "/admin/products")).toBe(false)
    expect(isAudited("POST", "/admin/layouts/products/configuration")).toBe(false)
    expect(isAudited("POST", "/admin/products")).toBe(true)
    expect(isAudited("DELETE", `/admin/v1/sellers/${sel}`)).toBe(true)
  })

  it("names the action and what it was on", () => {
    expect(describeAdminAction("POST", `/admin/v1/sellers/${sel}/verification/decision`, { decision: "approve", reason: "Papers fine" })).toEqual({
      action: "admin.sellers.verification.decision",
      entity_type: "sellers",
      entity_id: sel,
      after: { request: `POST /admin/v1/sellers/${sel}/verification/decision`, fields: ["decision", "reason"], values: { decision: "approve" } },
    })
    expect(describeAdminAction("DELETE", "/admin/products/prod_01M9K4DM12DB", undefined)).toMatchObject({ action: "admin.products.deleted", entity_id: "prod_01M9K4DM12DB" })
    expect(describeAdminAction("POST", "/admin/products", { title: "Saree" })).toMatchObject({ action: "admin.products", entity_type: "products", entity_id: null })
  })

  it("reads encoded ids and upper-case routes as the router does, and keeps every id", () => {
    expect(describeAdminAction("POST", "/admin/Products/%70rod_01M9K4DM12DB/variants/variant_01M9K4DM12DB", {})).toMatchObject({ action: "admin.products.variants", entity_type: "products", entity_id: "prod_01M9K4DM12DB", after: { ids: ["prod_01M9K4DM12DB", "variant_01M9K4DM12DB"] } })
    // An odd piece before the real id doesn't take its place.
    expect(describeAdminAction("POST", "/admin/x/0/products/prod_01M9K4DM12DB", {})).toMatchObject({ entity_id: "prod_01M9K4DM12DB" })
    expect(describeAdminAction("POST", "/admin/products/%zz", {})).toMatchObject({ entity_id: "%zz" })
  })

  it("logs a change whose browser hung up before the answer, but not a refused one", async () => {
    const run = async (writableFinished: boolean, statusCode: number) => {
      const emit = jest.fn().mockResolvedValue(undefined)
      const res = Object.assign(new EventEmitter(), { writableFinished, statusCode })
      const req = { method: "POST", originalUrl: "/admin/products", body: {}, ip: "10.0.0.1", get: () => undefined, auth_context: { actor_type: "user", actor_id: "user_1" }, scope: { resolve: () => ({ emit, error: jest.fn() }) } }
      auditAdminActions(req as never, res as never, jest.fn())
      res.emit("close")
      return emit.mock.calls[0]?.[0].data
    }
    expect((await run(true, 200)).after.outcome).toBeUndefined()
    expect((await run(false, 200)).after.outcome).toMatch(/^unknown/)
    expect(await run(true, 403)).toBeUndefined()
  })

  it("keeps the old and new value of switches and numbers that changed, never text", () => {
    expect(changedSettings({ shown: true }, { shown: false })).toEqual({ before: { shown: true }, after: { shown: false } })
    expect(changedSettings({ shown: true }, { shown: true })).toBeNull()
    expect(changedSettings({ support_phone: "9811111111", rules: null }, { support_phone: "9822222222", rules: { fee: 40, name: "Asha", slabs: [{ local: 50 }] } })).toEqual({
      before: { "rules.fee": null, "rules.slabs.0.local": null },
      after: { "rules.fee": 40, "rules.slabs.0.local": 50 },
    })
  })

  it("never keeps text that could be personal or secret", () => {
    const { after } = describeAdminAction("POST", "/admin/customers/cus_01M9K4DM12DB", { email: "a@example.test", phone: "9811111111", password: "hunter2hunter2", status: { nested: "secret" }, type: "x".repeat(61) })
    expect(after.fields).toEqual(["email", "phone", "password", "status", "type"])
    expect(after.values).toBeUndefined()
    expect(JSON.stringify(after)).not.toMatch(/example\.test|9811111111|hunter2|secret|xxx/)
  })
})

describe("price changes in the audit trail (#49)", () => {
  const p = (id: string, amount: number, more = {}) => seenPrice({ id, amount, currency_code: "inr", ...more })

  it("logs a changed amount even when Medusa replaced the price row", () => {
    expect(diffPrices([p("price_1", 2490)], [p("price_2", 1990)])).toEqual([
      { action: "price.changed", before: { amount: 2490, currency_code: "inr" }, after: { amount: 1990, currency_code: "inr" } },
    ])
    expect(diffPrices([p("price_1", 2490)], [p("price_2", 2490)])).toEqual([])
  })

  it("logs only the event's own prices and leaves the others for the event that owns them", () => {
    const t = (n: number) => new Date(1_000 * n)
    const usd = (id: string, amount: number) => seenPrice({ id, amount, currency_code: "usd" })
    const seen = [p("inr_1", 100), usd("usd_1", 10)].map((x) => ({ ...x, seen_at: t(1) }))
    // Someone else changed the dollar price before this event's snapshot was taken.
    const first = planPrices(seen, [p("inr_2", 90), usd("usd_2", 9)], t(2), ["inr_2"])
    expect(first.changes).toEqual([{ action: "price.changed", before: { amount: 100, currency_code: "inr" }, after: { amount: 90, currency_code: "inr" } }])
    expect(first.remember.map((r) => r.price_id)).toEqual(["inr_2", "usd_1"])
    expect(planPrices(first.remember, [p("inr_2", 90), usd("usd_2", 9)], t(3), ["usd_2"]).changes).toMatchObject([{ before: { amount: 10 }, after: { amount: 9 } }])
    // The old row's own "deleted" event says nothing about its replacement.
    expect(planPrices(seen, [p("inr_2", 90), usd("usd_1", 10)], t(2), ["inr_1"]).changes).toEqual([])
    // A removal is logged by its own event only.
    expect(planPrices(seen, [p("inr_1", 100)], t(2), ["inr_1"]).changes).toEqual([])
    expect(planPrices(seen, [p("inr_1", 100)], t(2), ["usd_1"]).changes).toMatchObject([{ action: "price.removed", before: { amount: 10 } }])
    expect(planPrices(seen, [p("inr_2", 90)], t(2), null).changes).toHaveLength(2)
  })

  it("keeps sale prices and rules apart from the normal price", () => {
    const sale = p("price_3", 999, { price_list_id: "plist_1", price_rules: [{ attribute: "region_id", operator: "eq", value: "reg_1" }] })
    expect(diffPrices([p("price_1", 2490)], [p("price_1", 2490), sale])).toEqual([
      { action: "price.added", before: null, after: { amount: 999, currency_code: "inr", price_list_id: "plist_1", rules: ["region_id eq reg_1"] } },
    ])
    expect(diffPrices([p("price_1", 2490), sale], [p("price_1", 2490)])[0]).toMatchObject({ action: "price.removed", after: null })
  })
})

it("filters by whole days in India", () => {
  const q = AuditEventsQuery.parse({ from: "2026-12-26", to: "2026-12-26", id: "user_1" })
  expect(auditFilters(q)).toEqual({
    $or: [{ entity_id: "user_1" }, { actor_id: "user_1" }],
    occurred_at: { $gte: new Date("2026-12-25T18:30:00Z"), $lt: new Date("2026-12-26T18:30:00Z") },
  })
  expect(AuditEventsQuery.safeParse({ id: "a' or 1=1" }).success).toBe(false)
})
