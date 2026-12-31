import { legalGaps } from "../brand-legal"
import { SBM_BRAND_CONFIG } from "../sbm-channel"

const full = {
  legal_name: "Petals Test Private Limited",
  head_office_address: "1 Test Road, Kochi, Kerala 682001",
  domain: "selectedbymike.in",
  support_email: "care@selectedbymike.in",
  support_phone: "+91 98470 12345",
  grievance_officer: { name: "Asha Nair", designation: "Grievance Officer", email: "grievance@selectedbymike.in", phone: "0484 200 0000", address: "1 Test Road, Kochi" },
}

describe("legalGaps (EC-282)", () => {
  it("is empty when every required detail is filled in", () => {
    expect(legalGaps(full)).toEqual([])
  })

  it("names each missing detail, blank ones included", () => {
    expect(legalGaps({ ...full, legal_name: " ", grievance_officer: { ...full.grievance_officer, phone: null } })).toEqual([
      { label: "Legal name", problem: "missing" },
      { label: "Grievance officer's phone", problem: "missing" },
    ])
    expect(legalGaps({})).toHaveLength(10)
  })

  it("flags the setup scripts' stand-ins and the fields they leave out", () => {
    const gaps = legalGaps(SBM_BRAND_CONFIG)
    const of = (p: string) => gaps.filter((g) => g.problem === p).map((g) => g.label)
    expect(of("placeholder")).toEqual(["Customer care email", "Customer care phone", "Grievance officer's name", "Grievance officer's email", "Grievance officer's address"])
    expect(of("missing")).toEqual(["Legal name", "Head office address", "Grievance officer's designation", "Grievance officer's phone"])
  })
})
