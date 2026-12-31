import { publicSellerDetails, SellerPublicDetails } from "../seller-public"
import { encrypt } from "../sensitive-data"

beforeAll(() => {
  process.env.SELLER_DATA_KEY = Buffer.alloc(32, 7).toString("base64")
})

const pickup = { type: "pickup", contact_name: "Ravi", phone: "9811111111", address_1: "1 Road", address_2: null, landmark: "Behind the temple", city: "Kochi", state: "KL", pincode: "682001" }

describe("what shoppers see about a seller", () => {
  it("returns only the allowed fields, whatever the seller row holds", () => {
    const seller = {
      id: "sel_1", legal_name: "Kochi Craft LLP", business_type: "llp", gstin_encrypted: encrypt("32ABCDE1234F1Z5"), pan_encrypted: encrypt("ABCDE1234F"), pan_last4: "234F", msme_number: "UDYAM-KL-01-0012345",
      website: "https://kochicraft.in", grievance_contact: { name: "Meera", phone: "9847012345", email: "care@kochicraft.in", note: "private" }, addresses: [pickup], bank_accounts: [{ account_last4: "3333" }], users: [{ email: "owner@kochi.test" }],
    }
    expect(publicSellerDetails(seller)).toEqual({
      legal_name: "Kochi Craft LLP",
      business_type: "llp",
      address: "1 Road, Kochi 682001, Kerala",
      contact: { name: "Meera", phone: "9847012345", email: "care@kochicraft.in" },
      website: "https://kochicraft.in",
      gstin: "32ABCDE1234F1Z5",
      msme_number: "UDYAM-KL-01-0012345",
    })
  })
  it("prefers the registered address, and survives missing or unreadable data", () => {
    expect(publicSellerDetails({ addresses: [pickup, { ...pickup, type: "registered", address_1: "9 Head Office" }] }).address).toBe("9 Head Office, Kochi 682001, Kerala")
    const error = jest.fn()
    expect(publicSellerDetails({ gstin_encrypted: "v1:broken" }, { error })).toEqual({ legal_name: null, business_type: null, address: null, contact: null, website: null, gstin: null, msme_number: null })
    expect(error).toHaveBeenCalledTimes(1)
  })
  it("accepts only real websites and Udyam numbers", () => {
    const contact = { name: "Meera", phone: "+91 98470 12345", email: "Care@Kochi.in" }
    const parse = (v: object) => SellerPublicDetails.safeParse({ contact, website: null, msme_number: null, ...v })
    expect(parse({ website: "kochicraft.in", msme_number: "udyam-kl-01-0012345" }).data).toEqual({ contact: { name: "Meera", phone: "9847012345", email: "care@kochi.in" }, website: "https://kochicraft.in", msme_number: "UDYAM-KL-01-0012345" })
    for (const website of ["javascript:alert(1)", "https://user:pw@shop.in", "http://127.0.0.1", "localhost", "shop.in:8080", "not a site"]) expect(parse({ website }).success).toBe(false)
    expect(parse({ msme_number: "KL-01" }).success).toBe(false)
    expect(parse({ pan: "ABCDE1234F" }).success).toBe(false)
  })
})
