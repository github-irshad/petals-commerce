import { renderTemplate } from "../notifications/templates"
import { canAppeal, firstReturnStatus, replyBy, SellerReturnDecision, shopperReturnView, teamMoves, type ReturnRow } from "../order-care/returns"

const row = (r: Partial<ReturnRow>) => ({ id: "rreq_1", refund_method: "original", upi_last4: null, decision_note: null, history: [], items: [], ...r }) as unknown as ReturnRow

describe("who looks at a return first (#127)", () => {
  it("approves ordinary low-risk returns, asks the seller when the item is blamed, and sends the rest to our team", () => {
    expect(firstReturnStatus("low", ["too_small", "too_big"], true)).toBe("approved")
    expect(firstReturnStatus("low", ["too_small", "damaged"], true)).toBe("requested")
    expect(firstReturnStatus("low", ["wrong_item"], false)).toBe("team_review")
    expect(firstReturnStatus("medium", ["too_small"], true)).toBe("team_review")
    expect(firstReturnStatus("high", ["damaged"], true)).toBe("team_review")
    expect(replyBy(new Date("2026-12-26T10:00:00Z")).toISOString()).toBe("2026-12-27T10:00:00.000Z")
  })

  it("lets the team reject once, and only uphold (close) after an appeal", () => {
    expect(teamMoves({ status: "team_review" })).toEqual(["approved", "rejected"])
    expect(teamMoves({ status: "team_review", appealed_at: new Date() })).toEqual(["approved", "closed"])
    expect(teamMoves({ status: "refunded" })).toEqual([])
  })

  it("allows one appeal, within 7 days of the last rejection", () => {
    const now = new Date("2026-12-26T10:00:00Z")
    const rejected = (at: string) => [{ status: "rejected" as const, at, by: "user_1" }]
    expect(canAppeal(row({ status: "rejected", history: rejected("2026-12-20T10:00:00Z") }), now)).toBe(true)
    expect(canAppeal(row({ status: "rejected", history: rejected("2026-12-18T10:00:00Z") }), now)).toBe(false)
    expect(canAppeal(row({ status: "rejected", history: rejected("2026-12-20T10:00:00Z"), appealed_at: now }), now)).toBe(false)
    expect(canAppeal(row({ status: "team_review", history: rejected("2026-12-26T09:00:00Z") }), now)).toBe(false)
  })

  it("shows the shopper the seller's reason only while our team checks it", () => {
    const seller = { seller_decision: "rejected" as const, seller_note: "It left us in perfect shape." }
    expect(shopperReturnView(row({ status: "team_review", ...seller }), null)).toMatchObject({ note: "It left us in perfect shape.", seller_rejected: true })
    expect(shopperReturnView(row({ status: "approved", ...seller }), null)).toMatchObject({ note: null, seller_rejected: false })
    expect(shopperReturnView(row({ status: "rejected", decision_note: "Worn.", ...seller }), null)).toMatchObject({ note: "Worn.", seller_rejected: false })
  })

  it("needs a plain-text reason to reject and refuses extra fields", () => {
    expect(SellerReturnDecision.safeParse({ decision: "approve" }).success).toBe(true)
    expect(SellerReturnDecision.safeParse({ decision: "approve", status: "refunded" }).success).toBe(false)
    expect(SellerReturnDecision.safeParse({ decision: "reject" }).success).toBe(false)
    expect(SellerReturnDecision.safeParse({ decision: "reject", note: "   no    " }).success).toBe(false)
    expect(SellerReturnDecision.safeParse({ decision: "reject", note: "<b>Not our fault</b>" }).success).toBe(false)
  })

  it("links the seller's email to the return, and never to a made-up path", () => {
    const mail = (return_id: string) => JSON.stringify(renderTemplate("seller-return-request", { order_number: "SBM-1001", reply_by: "2026-12-27T10:00:00Z", return_id }))
    expect(mail("rreq_01ABC")).toMatch(/returns\/rreq_01ABC/)
    expect(mail("rreq_01ABC")).toMatch(/SBM-1001/)
    expect(mail("../../evil")).not.toMatch(/evil/)
  })
})
