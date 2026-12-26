import { DEFAULT_RULES, metricViews, nextStep, noNumbers, type ActiveAction, type Numbers } from "../seller-health/rules"

const now = new Date("2026-12-26T00:00:00Z")
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000)
const late = (count: number, total: number): Numbers => ({ ...noNumbers(), late_dispatch: { count, total } })
const step = (n: Numbers, active: ActiveAction | null = null, grace: Date | null = null) => nextStep(n, DEFAULT_RULES, active, grace, now)
const active = (over: Partial<ActiveAction>): ActiveAction => ({ level: "warning", started_by: "system", starts_at: ago(8), slipped: { late_dispatch: 10 }, appeal_status: null, ...over })

describe("seller performance rules (#129)", () => {
  it("compares each number with its target, unrounded, and says when there are too few orders", () => {
    const by = (n: Numbers) => Object.fromEntries(metricViews(n, DEFAULT_RULES).map((m) => [m.key, m.state]))
    expect(by(noNumbers())).toEqual({ order_defect_rate: "none", replies_in_time: "none", late_dispatch: "none", seller_cancellations: "none", valid_tracking: "none" })
    expect(by(late(1, 50)).late_dispatch).toBe("ok")
    expect(by(late(1, 49)).late_dispatch).toBe("slipped")
    expect(by(late(1, 9)).late_dispatch).toBe("too_few")
    expect(by({ ...noNumbers(), replies_in_time: { count: 8, total: 10 } }).replies_in_time).toBe("slipped")
    expect(by({ ...noNumbers(), replies_in_time: { count: 9, total: 10 } }).replies_in_time).toBe("ok")
  })

  it("warns first, and never twice", () => {
    expect(step(late(0, 20))).toBeNull()
    expect(step(late(1, 9))).toBeNull()
    expect(step(late(2, 20))).toMatchObject({ type: "start", level: "warning", slipped: { late_dispatch: 10 }, reason: expect.stringContaining("Late dispatch is 10% (keep under 2%)") })
    expect(step(late(2, 20), active({ starts_at: ago(2) }))).toBeNull()
  })

  it("moves on one step at a time, only when the number hasn't improved", () => {
    expect(step(late(2, 20), active({}))).toMatchObject({ level: "restricted" })
    expect(step(late(1, 20), active({}))).toBeNull()
    expect(step(late(2, 20), active({ level: "restricted" }))).toBeNull()
    expect(step(late(2, 20), active({ level: "restricted", starts_at: ago(15) }))).toMatchObject({ level: "paused" })
    // A different number slipping counts as not improved.
    expect(step(late(2, 20), active({ slipped: { valid_tracking: 80 } }))).toMatchObject({ level: "restricted" })
  })

  it("lifts a warning or restriction once the numbers recover, but not a pause or our team's own step", () => {
    expect(step(late(0, 20), active({ level: "restricted" }))).toMatchObject({ type: "end" })
    // Fewer orders isn't recovery: still out of target, or nothing left to count, keeps the step.
    expect(step(late(1, 9), active({ level: "restricted" }))).toBeNull()
    expect(step(noNumbers(), active({ level: "restricted" }))).toBeNull()
    expect(step(late(0, 1), active({ level: "restricted" }))).toBeNull()
    // A cause with too few orders goes along to the next step, and still holds it when the newer one recovers.
    const tracking = { count: 5, total: 20 }
    const next = step({ ...late(1, 9), valid_tracking: tracking }, active({}))
    expect(next).toMatchObject({ level: "restricted", slipped: { late_dispatch: 10, valid_tracking: 25 } })
    expect(step({ ...late(1, 9), valid_tracking: { count: 20, total: 20 } }, active({ level: "restricted", slipped: (next as { slipped: ActiveAction["slipped"] }).slipped }))).toBeNull()
    expect(step(late(0, 20), active({ level: "paused" }))).toBeNull()
    expect(step(late(0, 20), active({ started_by: "user_1" }))).toBeNull()
    expect(step(late(5, 20), active({ started_by: "user_1", starts_at: ago(90) }))).toBeNull()
  })

  it("waits while an appeal is open and after our team lifted a step", () => {
    expect(step(late(2, 20), active({ appeal_status: "open" }))).toBeNull()
    expect(step(late(2, 20), null, new Date(now.getTime() + 1))).toBeNull()
    expect(step(late(2, 20), null, ago(1))).toMatchObject({ level: "warning" })
  })
})
