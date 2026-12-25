import { addOneMonth, canMove, canReopen, CreateGrievance, dueDates, ticketReference } from "../support"
import { renderTemplate } from "../notifications/templates"
import { safeErrorCode } from "../notifications/support"

describe("support tickets (#47)", () => {
  it("numbers grievances GRV- and problems T-", () => {
    expect(ticketReference("grievance", 1)).toBe("GRV-1001")
    expect(ticketReference("problem", 42)).toBe("T-1042")
  })

  it("gives 48 hours to acknowledge and one calendar month to resolve", () => {
    const at = new Date("2026-01-31T10:00:00Z")
    const d = dueDates(at)
    expect(d.acknowledge_by.toISOString()).toBe("2026-02-02T10:00:00.000Z")
    expect(d.resolve_by.toISOString()).toBe("2026-02-28T10:00:00.000Z")
    expect(addOneMonth(new Date("2026-12-23T05:00:00Z")).toISOString()).toBe("2027-01-23T05:00:00.000Z")
    expect(addOneMonth(new Date("2028-01-31T00:00:00Z")).toISOString()).toBe("2028-02-29T00:00:00.000Z")
  })

  it("allows only new → acknowledged → resolved", () => {
    expect(canMove("new", "acknowledged")).toBe(true)
    expect(canMove("new", "resolved")).toBe(true)
    expect(canMove("acknowledged", "resolved")).toBe(true)
    expect(canMove("acknowledged", "new")).toBe(false)
    expect(canMove("resolved", "acknowledged")).toBe(false)
  })

  it("keeps thread moves to who may make them (#186)", () => {
    expect(canMove("acknowledged", "waiting", "team")).toBe(true)
    expect(canMove("acknowledged", "waiting", "shopper")).toBe(false)
    expect(canMove("waiting", "acknowledged", "shopper")).toBe(true)
    expect(canMove("waiting", "acknowledged", "team")).toBe(false)
    expect(canMove("waiting", "resolved", "shopper")).toBe(true)
    expect(canMove("resolved", "acknowledged", "shopper")).toBe(true)
    expect(canMove("resolved", "acknowledged", "team")).toBe(false)
    expect(canMove("acknowledged", "escalated", "shopper")).toBe(true)
    expect(canMove("acknowledged", "escalated", "team")).toBe(false)
    expect(canMove("escalated", "acknowledged", "shopper")).toBe(false)
    const now = new Date("2026-12-25T00:00:00Z")
    expect(canReopen({ status: "resolved", resolved_at: new Date(now.getTime() - 6 * 86_400_000) }, now)).toBe(true)
    expect(canReopen({ status: "resolved", resolved_at: new Date(now.getTime() - 8 * 86_400_000) }, now)).toBe(false)
    expect(canReopen({ status: "acknowledged", resolved_at: null }, now)).toBe(false)
  })

  it("cleans the form and refuses links in the name", () => {
    const ok = CreateGrievance.parse({ name: " Asha ", email: "a@b.in", phone: "+91 98111-11111", description: "  A long enough complaint text\u0007 here.  " })
    expect(ok).toMatchObject({ name: "Asha", phone: "9811111111", description: "A long enough complaint text here." })
    expect(CreateGrievance.safeParse({ name: "www.spam.in", email: "a@b.in", description: "A long enough complaint text here." }).success).toBe(false)
  })

  it("logs only an error code, never a message that may hold an email", () => {
    const smtp = Object.assign(new Error("Recipient asha@example.com rejected"), { code: "EENVELOPE", responseCode: 550 })
    expect(safeErrorCode(smtp)).toBe("EENVELOPE 550")
    expect(safeErrorCode(new TypeError("bad asha@example.com"))).toBe("TypeError")
    expect(safeErrorCode({ code: "a@b.c<x>" })).not.toContain("@")
    expect(safeErrorCode(null)).toBe("Error")
  })

  it("acknowledges with our own words only, escaped", () => {
    const r = renderTemplate("shopper-grievance-received", {
      reference: "GRV-1001\"><script>",
      filed_at: "2026-12-23T05:00:00Z",
      resolve_by: "2027-01-23T05:00:00Z",
      officer_name: "<b>Officer</b>",
      officer_email: "grievance@example.com",
    })
    expect(r.subject).toBe("We've received your complaint GRV-1001")
    expect(r.text).toContain("23 January 2027")
    expect(r.text).toContain("Consumer Protection (E-Commerce) Rules, 2020")
    expect(r.html).not.toContain("<b>Officer</b>")
    expect(r.html).toContain("&lt;b&gt;Officer&lt;/b&gt;")
  })
})
