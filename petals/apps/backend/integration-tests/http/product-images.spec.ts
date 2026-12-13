import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import sharp from "sharp"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { declare } from "../helpers/declaration"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

function tokenFor(container: MedusaContainer, actorType: string, actorId: string, identityId: string) {
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  return {
    headers: {
      authorization: `Bearer ${generateJwtToken(
        { actor_id: actorId, actor_type: actorType, auth_identity_id: identityId, app_metadata: {} },
        { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
      )}`,
    },
  }
}

const photo = (w = 1200, h = 1500, fmt: "jpeg" | "png" = "jpeg") =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#b08850" } })[fmt]().toBuffer()

function form(files: { buf: Buffer; name: string; type?: string }[]) {
  const fd = new FormData()
  for (const f of files) fd.append("files", new Blob([new Uint8Array(f.buf)], { type: f.type ?? "image/jpeg" }), f.name)
  return fd
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let seller: { headers: Record<string, string> }
    let other: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let productId: string

    beforeEach(async () => {
      const container = getContainer()
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) =>
        (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
      ])
      await sellers.createSellerAddresses({ seller_id: a.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" })
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@kochi.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("mike@test.local"))
      const [cat] = await container.resolve(Modules.PRODUCT).createProductCategories([{ name: "Sarees", handle: "sarees", is_active: true }])
      const { data } = await api.post(
        "/seller/v1/products",
        { title: "Kasavu saree", category_id: cat.id, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, price: 2490, quantity: 3 }] },
        seller
      )
      productId = data.product.id
    })

    it("re-encodes photos to WebP with generated names, and sets the thumbnail", async () => {
      const res = await api.post(`/seller/v1/products/${productId}/images`, form([{ buf: await photo(), name: "../../evil.php.jpg" }, { buf: await photo(800, 1000, "png"), name: "b.png", type: "image/png" }]), seller)
      expect(res.status).toBe(201)
      expect(res.data.added).toBe(2)
      const p = (await api.get(`/seller/v1/products/${productId}`, seller)).data.product
      expect(p.images).toHaveLength(2)
      for (const img of p.images) {
        expect(img.url).toMatch(/products\/[0-9a-f-]{36}.*\.webp$/)
        expect(img.url).not.toContain("evil")
      }
      expect(p.thumbnail).toBe(p.images[0].url)

      const removed = await api.delete(`/seller/v1/products/${productId}/images/${p.images[0].id}`, seller)
      expect(removed.data.removed).toBe(p.images[0].id)
      const after = (await api.get(`/seller/v1/products/${productId}`, seller)).data.product
      expect(after.images).toHaveLength(1)
      expect(after.thumbnail).toBe(after.images[0].url)
    })

    it("refuses files that aren't photos, too small, SVG, other sellers and pending products", async () => {
      const text = await api.post(`/seller/v1/products/${productId}/images`, form([{ buf: Buffer.from("not an image at all, just text"), name: "x.jpg" }]), seller).catch(fail)
      expect(text.status).toBe(400)
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      expect((await api.post(`/seller/v1/products/${productId}/images`, form([{ buf: svg, name: "x.svg", type: "image/svg+xml" }]), seller).catch(fail)).status).toBe(400)
      const tiny = await api.post(`/seller/v1/products/${productId}/images`, form([{ buf: await photo(200, 250), name: "t.jpg" }]), seller).catch(fail)
      expect(tiny.status).toBe(400)
      expect(tiny.data.message).toContain("at least 600 pixels")
      expect((await api.post(`/seller/v1/products/${productId}/images`, form([{ buf: await photo(), name: "a.jpg" }]), other).catch(fail)).status).toBe(404)
      expect((await api.post(`/seller/v1/products/${productId}/images`, form([]), seller).catch(fail)).status).toBe(400)

      await declare(api, productId, admin)
      await api.post(`/seller/v1/products/${productId}/submit`, {}, seller)
      const locked = await api.post(`/seller/v1/products/${productId}/images`, form([{ buf: await photo(), name: "a.jpg" }]), seller).catch(fail)
      expect(locked.status).toBe(400)
      expect(locked.data.message).toContain("waiting for review")
    })

    it("refuses non-image, non-CSV admin uploads (nothing else reaches the public bucket)", async () => {
      const fd = new FormData()
      fd.append("files", new Blob(["<script>alert(1)</script>"], { type: "text/html" }), "x.html")
      expect((await api.post("/admin/uploads", fd, admin).catch(fail)).status).toBe(400)
      const csv = new FormData()
      csv.append("files", new Blob(["title\nSaree"], { type: "text/csv" }), "products.csv")
      const ok = await api.post("/admin/uploads", csv, admin)
      expect(ok.data.files[0].url).toMatch(/imports\/[0-9a-f-]{36}.*\.csv$/)
    })

    it("also re-encodes admin uploads", async () => {
      const fd = new FormData()
      fd.append("files", new Blob([new Uint8Array(await photo(1000, 1250, "png"))], { type: "image/png" }), "admin.png")
      const { data } = await api.post("/admin/uploads", fd, admin)
      expect(data.files[0].url).toMatch(/\.webp$/)
    })
  },
})
