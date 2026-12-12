import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import sharp from "sharp"
import { getPrivateStorage } from "../../src/lib/private-storage"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any>; headers: Record<string, string> }
const fail = (error: { response: Res }) => error.response
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } })

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n")
// Real photos; the JPEG carries data appended after the picture.
let JPG: Buffer
let PNG: Buffer
beforeAll(async () => {
  const blank = () => sharp({ create: { width: 40, height: 20, channels: 3, background: "#336699" } })
  JPG = Buffer.concat([await blank().jpeg().toBuffer(), Buffer.from("MARKER-PAN")])
  PNG = await blank().png().toBuffer()
})

function form(type: string, file?: Buffer, name = "document.pdf") {
  const fd = new FormData()
  fd.append("type", type)
  if (file) fd.append("file", new Blob([new Uint8Array(file)]), name)
  return fd
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    async function seller(email: string) {
      const password = "kasavu-and-teak-2026"
      const { data: reg } = await api.post("/auth/seller_user/emailpass/register", { email, password })
      const { data } = await api.post(
        "/seller/v1/register",
        { name: "Anu", phone: "9847012345", display_name: "Kochi Looms" },
        bearer(reg.token)
      )
      const { data: login } = await api.post("/auth/seller_user/emailpass", { email, password })
      // Email confirmed (the code flow itself is tested in seller-signup and seller-email-code).
      const sellerService = getContainer().resolve("seller") as { listSellerUsers: Function; updateSellerUsers: Function }
      const [me] = await sellerService.listSellerUsers({ email })
      await sellerService.updateSellerUsers({ id: me.id, email_verified_at: new Date() })
      return { token: login.token as string, sellerId: data.seller.id as string }
    }

    async function admin() {
      const container = getContainer()
      const user = await container.resolve(Modules.USER).createUsers({ email: "admin@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: "admin@test.local" }],
      })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      return bearer(
        generateJwtToken(
          { actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} },
          { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
        )
      )
    }

    const PROFILE = {
      selling_categories: ["womens-wear", "skin-care"],
      sells_other_brands: true,
      grievance_contact: { name: "Anu Thomas", phone: "9847012345", email: "Care@KochiLooms.test" },
    }

    it("sets required documents from what the seller sells", async () => {
      const { token } = await seller("a@docs.test")
      const plain = await api.post(
        "/seller/v1/onboarding/documents/profile",
        { ...PROFILE, selling_categories: ["mens-wear"], sells_other_brands: false },
        bearer(token)
      )
      expect(plain.data.onboarding.documents.required.map((d: { type: string }) => d.type)).toEqual([
        "gst_certificate",
        "pan_card",
        "cancelled_cheque",
      ])
      const full = await api.post("/seller/v1/onboarding/documents/profile", PROFILE, bearer(token))
      expect(full.data.onboarding.documents.required.map((d: { type: string }) => d.type)).toEqual([
        "gst_certificate",
        "pan_card",
        "cancelled_cheque",
        "brand_authorisation",
        "cosmetic_licence",
      ])
      expect(full.data.onboarding.documents.grievance_contact.email).toBe("care@kochilooms.test")
    })

    it("uploads, encrypts at rest, replaces, and completes step 4", async () => {
      const { token, sellerId } = await seller("b@docs.test")
      await api.post("/seller/v1/onboarding/documents/profile", PROFILE, bearer(token))
      const files: [string, Buffer][] = [
        ["gst_certificate", PDF],
        ["pan_card", JPG],
        ["cancelled_cheque", PNG],
        ["brand_authorisation", PDF],
        ["cosmetic_licence", PDF],
      ]
      let last = undefined as unknown as Res
      for (const [type, file] of files) {
        last = await api.post("/seller/v1/onboarding/documents", form(type, file), bearer(token))
        expect(last.status).toBe(201)
      }
      const docs = last.data.onboarding.documents.required
      expect(docs.every((d: { status: string }) => d.status === "uploaded")).toBe(true)
      expect(last.data.onboarding.steps.find((s: { key: string }) => s.key === "documents").done).toBe(true)

      // Re-upload replaces the old one.
      await api.post("/seller/v1/onboarding/documents", form("pan_card", JPG, "pan-v2.jpg"), bearer(token))

      const adminHeaders = await admin()
      const list = await api.get(`/admin/v1/sellers/${sellerId}/documents`, adminHeaders)
      const pans = list.data.documents.filter((d: { type: string }) => d.type === "pan_card")
      expect(pans.map((d: { status: string }) => d.status).sort()).toEqual(["replaced", "uploaded"])

      // Stored encrypted, under a generated key (not the file name).
      const sellers = getContainer().resolve("seller") as { listSellerDocuments: Function }
      const [stored] = await sellers.listSellerDocuments({ seller_id: sellerId, type: "pan_card", status: "uploaded" })
      expect(stored.file_key).not.toContain("pan-v2")
      const raw = await getPrivateStorage().get(stored.file_key)
      expect(raw.includes(Buffer.from("MARKER-PAN"))).toBe(false)

      // Admin download returns the re-encoded photo (appended data gone), as an attachment.
      const panId = pans.find((d: { status: string }) => d.status === "uploaded").id
      const file = await api.get(`/admin/v1/sellers/${sellerId}/documents/${panId}/file`, {
        ...adminHeaders,
        responseType: "arraybuffer",
      })
      const downloaded = Buffer.from(file.data as unknown as ArrayBuffer)
      expect(downloaded.includes(Buffer.from("MARKER-PAN"))).toBe(false)
      const meta = await sharp(downloaded).metadata()
      expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 40, 20])
      expect(file.headers["content-disposition"]).toMatch(/^attachment;/)
      expect(file.headers["cache-control"]).toBe("no-store")
    })

    it("refuses wrong types, scripted PDFs, oversize files and missing files", async () => {
      const { token } = await seller("c@docs.test")
      const exe = Buffer.from("MZ\x90\x00 this is not a document")
      const scripted = Buffer.from("%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>\n%%EOF")
      const big = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(10 * 1024 * 1024 + 10, 0x20)])
      for (const body of [form("pan_card", exe, "pan.pdf"), form("gst_certificate", scripted), form("gst_certificate", big), form("gst_certificate")]) {
        const res = await api.post("/seller/v1/onboarding/documents", body, bearer(token)).catch(fail)
        expect(res.status).toBe(400)
      }
      const badType = await api.post("/seller/v1/onboarding/documents", form("selfie", PDF), bearer(token)).catch(fail)
      expect(badType.status).toBe(400)
    })

    it("keeps documents private: admin only, and only under their own seller", async () => {
      const a = await seller("d@docs.test")
      const b = await seller("e@docs.test")
      await api.post("/seller/v1/onboarding/documents", form("gst_certificate", PDF), bearer(a.token))
      const adminHeaders = await admin()
      const { data } = await api.get(`/admin/v1/sellers/${a.sellerId}/documents`, adminHeaders)
      const docId = data.documents[0].id

      // Seller tokens can't use admin routes.
      const asSeller = await api.get(`/admin/v1/sellers/${a.sellerId}/documents/${docId}/file`, bearer(a.token)).catch(fail)
      expect(asSeller.status).toBe(401)
      // Document id under the wrong seller is not found.
      const wrongSeller = await api.get(`/admin/v1/sellers/${b.sellerId}/documents/${docId}/file`, adminHeaders).catch(fail)
      expect(wrongSeller.status).toBe(404)
      // No login at all.
      expect((await api.post("/seller/v1/onboarding/documents", form("gst_certificate", PDF)).catch(fail)).status).toBe(401)
    })
  },
})
