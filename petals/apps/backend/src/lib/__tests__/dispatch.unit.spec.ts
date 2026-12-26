import { arrivalWindow, isoDate } from "../delivery/dates"
import { acceptBy, awayUntil, dispatchBy, dispatchCalendar, dispatchDay, DispatchSettings, parseDispatchRules, readyDays, SaveDispatchSettings, type DispatchSettingsType } from "../dispatch"

const S: DispatchSettingsType = { working_days: [1, 2, 3, 4, 5, 6], cut_off: "14:00", packing_days: 1, holidays: [] }
const ist = (s: string) => new Date(`${s}+05:30`)
const day = (placed: string, days: number, s: DispatchSettingsType = S, platform: string[] = []) =>
  isoDate(dispatchDay(ist(placed), days, dispatchCalendar(s, { holidays: platform.map((date) => ({ date, name: "Holiday" })) })))

describe("dispatch deadlines (#116)", () => {
  it("counts an order after cut-off, before a day off, from the next working day", () => {
    // Saturday 19 Dec 2026, 8 pm, cut-off 2 pm, Sunday off: counts as Monday's
    expect(day("2026-12-19T20:00:00", 0)).toBe("2026-12-21")
    expect(day("2026-12-19T20:00:00", 1)).toBe("2026-12-22")
    expect(day("2026-12-19T20:00:00", 2)).toBe("2026-12-23")
  })

  it("counts an order placed on a day off from the next working day, at any hour", () => {
    // Sunday morning is before the cut-off time, but Sunday is off
    expect(day("2026-12-20T09:00:00", 0)).toBe("2026-12-21")
    expect(day("2026-12-20T20:00:00", 0)).toBe("2026-12-21")
  })

  it("keeps the same day before the cut-off, and moves at the cut-off itself", () => {
    expect(day("2026-12-18T13:59:59", 0)).toBe("2026-12-18")
    expect(day("2026-12-18T14:00:00", 0)).toBe("2026-12-19")
    expect(day("2026-12-18T14:30:00", 0, { ...S, cut_off: "16:00" })).toBe("2026-12-18")
    // Just after midnight in India is still the previous day in UTC
    expect(day("2026-12-18T00:30:00", 0)).toBe("2026-12-18")
  })

  it("skips the seller's days off, their holidays and platform holidays", () => {
    // Weekdays only: Friday evening + 1 day is Tuesday
    expect(day("2026-12-18T20:00:00", 1, { ...S, working_days: [1, 2, 3, 4, 5] })).toBe("2026-12-22")
    expect(day("2026-12-18T10:00:00", 1, { ...S, holidays: [{ date: "2026-12-19", name: "Shop closed" }] })).toBe("2026-12-21")
    expect(day("2026-12-24T10:00:00", 1, S, ["2026-12-25"])).toBe("2026-12-26")
    // Across the year end
    expect(day("2026-12-31T20:00:00", 1, S, ["2027-01-01"])).toBe("2027-01-04")
  })

  it("is due at 6 pm India time", () => {
    expect(dispatchBy(ist("2026-12-18T10:00:00"), 0, dispatchCalendar(S)).toISOString()).toBe("2026-12-18T12:30:00.000Z")
  })

  it("counts the accept window only in the seller's working hours (#113)", () => {
    const by = (placed: string, hours = 2, s: DispatchSettingsType = S, platform: string[] = []) =>
      acceptBy(ist(placed), hours, dispatchCalendar(s, { holidays: platform.map((date) => ({ date, name: "Holiday" })) }))
    expect(by("2026-12-18T11:15:00")).toEqual(ist("2026-12-18T13:15:00"))
    // Before opening, and exactly up to closing
    expect(by("2026-12-18T03:00:00")).toEqual(ist("2026-12-18T12:00:00"))
    expect(by("2026-12-18T16:00:00")).toEqual(ist("2026-12-18T18:00:00"))
    // Late in the day carries over; after closing waits for the next working day
    expect(by("2026-12-18T17:00:00")).toEqual(ist("2026-12-19T11:00:00"))
    expect(by("2026-12-19T17:30:00")).toEqual(ist("2026-12-21T11:30:00"))
    expect(by("2026-12-18T23:30:00")).toEqual(ist("2026-12-19T12:00:00"))
    // Days off and holidays never count, and a long window spans days
    expect(by("2026-12-20T12:00:00")).toEqual(ist("2026-12-21T12:00:00"))
    expect(by("2026-12-24T17:00:00", 2, S, ["2026-12-25"])).toEqual(ist("2026-12-26T11:00:00"))
    expect(by("2026-12-18T10:00:00", 20)).toEqual(ist("2026-12-21T14:00:00"))
  })

  it("keeps rules saved before accept times existed, with 2 hours", () => {
    const holidays = [{ date: "2026-12-25", name: "Christmas" }]
    expect(parseDispatchRules({ holidays })).toEqual({ holidays, accept_hours: 2 })
    expect(parseDispatchRules({ holidays, accept_hours: 4 }).accept_hours).toBe(4)
    expect(parseDispatchRules({ holidays, accept_hours: 0 }).accept_hours).toBe(2)
  })

  it("uses the slower of the product's and the seller's time, or 3 days when neither is known", () => {
    expect(readyDays(null, null)).toBe(3)
    expect(readyDays(null, S)).toBe(1)
    expect(readyDays(5, S)).toBe(5)
    expect(readyDays(1, { ...S, packing_days: 2 })).toBe(2)
    expect(readyDays(null, { ...S, packing_days: 0 })).toBe(0)
  })

  it("gives shoppers arrival dates from the same calendar", () => {
    const cal = dispatchCalendar(S, { holidays: [{ date: "2026-12-25", name: "Christmas" }] })
    // Thursday 24 Dec after cut-off, Friday is a holiday: counts as Saturday; +1 → Monday 28; courier 1–2 days
    expect(arrivalWindow(1, 1, 2, ist("2026-12-24T15:00:00"), cal)).toEqual({ arrives_from: "2026-12-29", arrives_to: "2026-12-30" })
    // A courier in transit over the holiday skips it, but not the seller's own holiday
    expect(arrivalWindow(0, 1, 1, ist("2026-12-24T10:00:00"), cal).arrives_from).toBe("2026-12-26")
    expect(arrivalWindow(0, 1, 1, ist("2026-12-24T10:00:00"), dispatchCalendar({ ...S, holidays: [{ date: "2026-12-25", name: "Off" }] })).arrives_from).toBe("2026-12-25")
  })

  it("is away from the first day until the day before the return date, in India time", () => {
    const v = { vacation_from: "2026-12-20", vacation_until: "2026-12-27" }
    expect(awayUntil(v, ist("2026-12-19T23:59:00"))).toBeNull()
    expect(awayUntil(v, ist("2026-12-20T00:01:00"))).toBe("2026-12-27")
    expect(awayUntil(v, ist("2026-12-26T23:59:00"))).toBe("2026-12-27")
    expect(awayUntil(v, ist("2026-12-27T00:01:00"))).toBeNull()
    expect(awayUntil(null)).toBeNull()
  })

  it("refuses settings that would leave no working day or make no sense", () => {
    const bad = (o: object) => DispatchSettings.safeParse({ ...S, ...o }).success
    expect(bad({})).toBe(true)
    expect(bad({ working_days: [] })).toBe(false)
    expect(bad({ working_days: [1, 1] })).toBe(false)
    expect(bad({ working_days: [7] })).toBe(false)
    expect(bad({ cut_off: "23:59" })).toBe(false)
    expect(bad({ holidays: [{ date: "2026-02-30", name: "x" }] })).toBe(false)
    expect(bad({ holidays: [{ date: "2026-12-25", name: "a" }, { date: "2026-12-25", name: "b" }] })).toBe(false)
    expect(bad({ extra: true })).toBe(false)
    const save = (vacation: unknown) => SaveDispatchSettings.safeParse({ ...S, vacation }).success
    expect(save(null)).toBe(true)
    expect(save({ from: "2099-01-01", until: "2099-01-05" })).toBe(true)
    expect(save({ from: "2099-01-05", until: "2099-01-05" })).toBe(false)
    expect(save({ from: "2020-01-01", until: "2020-01-05" })).toBe(false)
  })
})
