import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { batchLinkProductsToCategoryWorkflow } from "@medusajs/medusa/core-flows"
import { ATTRIBUTE_SET_MODULE } from "../../src/modules/attribute-set"
import { CATEGORIES } from "../../src/lib/catalogue"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import sbmSuitableFor from "../../src/migration-scripts/sbm-suitable-for"

jest.setTimeout(3 * 60 * 1000)

/** EC-343: the update works before and after EC-334 had split bags, footwear and accessories into women's and men's. */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const run = (script: (args: never) => Promise<unknown>) => script({ container: getContainer() } as never)
    const catalogue = () => getContainer().resolve(Modules.PRODUCT)
    const sets = () => getContainer().resolve(ATTRIBUTE_SET_MODULE) as { listAttributes(f: unknown): Promise<{ id: string; rank: number; code: string }[]>; deleteAttributes(ids: string[]): Promise<void> }
    const byHandle = async (handle: string) => (await catalogue().listProductCategories({ handle }))[0]
    const add = async (title: string, ...handles: string[]) => {
      const product = await catalogue().createProducts({ title })
      for (const h of handles) await batchLinkProductsToCategoryWorkflow(getContainer()).run({ input: { id: (await byHandle(h)).id, add: [product.id] } })
    }
    /** Every product with its categories and who it suits. */
    const products = async () => {
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: ["title", "categories.handle", "attribute_values.value"] })
      return Object.fromEntries((data as Record<string, any>[]).map((p) => [p.title, [p.categories.map((c: { handle: string }) => c.handle), (p.attribute_values ?? []).filter(Boolean).map((v: { value: unknown }) => v.value)]]))
    }

    beforeEach(async () => {
      await run(sbmCatalogueStructure)
      // As it was before: no "Suitable for" yet.
      await sets().deleteAttributes((await sets().listAttributes({ code: "suitable_for" })).map((a) => a.id))
    })

    it("puts Women's and Men's bags back together, each product with the sides it was on", async () => {
      const [women, men, bags] = [await byHandle("womens-wear"), await byHandle("mens-wear"), await byHandle("bags")]
      await catalogue().updateProductCategories(bags.id, { handle: "womens-bags", parent_category_id: women.id, metadata: { nav_hidden: true, nav_rank: 5 } })
      const mens = await catalogue().createProductCategories({ name: "Bags", handle: "mens-bags", is_active: true, parent_category_id: men.id })
      await catalogue().createProductCategories({ name: "Laptop bags", handle: "laptop-bags", is_active: true, parent_category_id: mens.id })
      await add("Tote", "womens-bags")
      await add("Messenger", "mens-bags")
      await add("Jute shopper", "womens-bags", "mens-bags")
      await add("Laptop sleeve", "laptop-bags")

      await run(sbmSuitableFor)
      const expected = {
        Tote: [["bags"], [["Women"]]],
        Messenger: [["bags"], [["Men"]]],
        "Jute shopper": [["bags"], [["Women", "Men"]]],
        "Laptop sleeve": [["laptop-bags"], []],
      }
      expect(await products()).toEqual(expected)
      // The original record, so fees set for it still count. Only Women's was switched off, so it shows.
      expect(await byHandle("bags")).toMatchObject({ id: bags.id, name: "Bags", parent_category_id: null, mpath: bags.id, metadata: { nav_hidden: false, nav_rank: 5 } })
      expect((await byHandle("laptop-bags")).parent_category_id).toBe(bags.id)
      expect((await catalogue().listProductCategories({}, { take: 50 })).map((c) => c.handle).sort()).toEqual([...CATEGORIES.map((c) => c.handle), "laptop-bags"].sort())
      const fields = await sets().listAttributes({ code: "suitable_for" })
      expect(fields.map((a) => a.rank)).toEqual([0, 0, 0])

      await run(sbmSuitableFor)
      expect(await products()).toEqual(expected)
      expect(await sets().listAttributes({ code: "suitable_for" })).toHaveLength(3)
    })

    it("marks products that were never split as suitable for both, and leaves other categories alone", async () => {
      await add("Kolhapuri", "footwear")
      await add("Kurta", "mens-clothing")
      await run(sbmSuitableFor)
      expect(await products()).toEqual({ Kolhapuri: [["footwear"], [["Women", "Men"]]], Kurta: [["mens-clothing"], []] })
    })
  },
})
