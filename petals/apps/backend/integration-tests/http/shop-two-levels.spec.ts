import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { batchLinkProductsToCategoryWorkflow } from "@medusajs/medusa/core-flows"
import { ATTRIBUTE_SET_MODULE } from "../../src/modules/attribute-set"
import { CATEGORIES } from "../../src/lib/catalogue"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import sbmShopNavigation from "../../src/migration-scripts/sbm-shop-navigation"
import sbmShopTwoLevels from "../../src/migration-scripts/sbm-shop-two-levels"

jest.setTimeout(3 * 60 * 1000)

/** The nine categories side by side, as databases from before EC-334 have them. */
const OLD: [handle: string, name: string, set: string, parent?: string][] = [
  ["mens-wear", "Men's wear", "apparel"],
  ["womens-wear", "Women's wear", "apparel"],
  ["ethnic-wear", "Ethnic wear", "apparel"],
  ["fabrics", "Fabrics", "fabrics", "ethnic-wear"],
  ["footwear", "Footwear", "footwear"],
  ["bags", "Bags", "bags"],
  ["accessories", "Accessories", "accessories"],
  ["skin-care", "Skin care", "skin-care"],
  ["hair-care", "Hair care", "hair-care"],
]

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const run = (script: (args: never) => Promise<unknown>) => script({ container: getContainer() } as never)
    const tree = async () => {
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "product_category",
        fields: ["id", "name", "handle", "mpath", "rank", "metadata", "parent_category.handle", "products.title", "attribute_set.handle"],
      })
      return new Map(
        (data as Record<string, any>[])
          .sort((a, b) => a.rank - b.rank)
          .map((c) => [c.handle as string, { id: c.id, name: c.name, mpath: c.mpath, hidden: c.metadata?.nav_hidden === true, parent: c.parent_category?.handle ?? null, set: c.attribute_set?.handle ?? null, products: (c.products ?? []).map((p: { title: string }) => p.title).sort() }])
      )
    }

    it("moves the old categories under Women, Men and Hair and skin without losing a product", async () => {
      const container = getContainer()
      const catalogue = container.resolve(Modules.PRODUCT)
      const link = container.resolve(ContainerRegistrationKeys.LINK)
      const sets = container.resolve(ATTRIBUTE_SET_MODULE) as { createAttributeSets(d: unknown): Promise<{ id: string }> }
      const setIds = new Map<string, string>()
      const ids: Record<string, string> = {}
      for (const [handle, name, set, parent] of OLD) {
        if (!setIds.has(set)) setIds.set(set, (await sets.createAttributeSets({ handle: set, name: set })).id)
        const metadata = handle === "bags" || handle === "mens-wear" ? { nav_hidden: true, nav_rank: 5, nav_label: "Old" } : { nav_rank: 1 }
        const c = await catalogue.createProductCategories({ name, handle, is_active: true, parent_category_id: parent ? ids[parent] : null, metadata })
        ids[handle] = c.id
        await link.create({ [Modules.PRODUCT]: { product_category_id: c.id }, [ATTRIBUTE_SET_MODULE]: { attribute_set_id: setIds.get(set)! } })
        const product = await catalogue.createProducts({ title: `In ${handle}` })
        await batchLinkProductsToCategoryWorkflow(container).run({ input: { id: c.id, add: [product.id] } })
      }

      await run(sbmShopTwoLevels)
      const after = await tree()
      expect([...after.keys()].sort()).toEqual(CATEGORIES.map((c) => c.handle).sort())
      for (const c of CATEGORIES) expect([c.handle, after.get(c.handle)]).toEqual([c.handle, expect.objectContaining({ name: c.name, parent: c.parent ?? null, set: c.attributeSet ?? null })])

      // Records moved, so fees set for a category still find it.
      expect(after.get("womens-ethnic-wear")!.id).toBe(ids["ethnic-wear"])
      expect(after.get("fabrics")!.mpath).toBe([ids["womens-wear"], ids["ethnic-wear"], ids.fabrics].join("."))
      expect(after.get("hair-care")!.mpath).toBe([after.get("hair-and-skin")!.id, ids["hair-care"]].join("."))

      const products = Object.fromEntries([...after].filter(([, c]) => c.products.length).map(([h, c]) => [h, c.products]))
      expect(products).toEqual({
        "womens-clothing": ["In womens-wear"],
        "mens-clothing": ["In mens-wear"],
        "womens-ethnic-wear": ["In ethnic-wear"],
        "mens-ethnic-wear": ["In ethnic-wear"],
        // One category for everyone (EC-343).
        footwear: ["In footwear"],
        bags: ["In bags"],
        accessories: ["In accessories"],
        fabrics: ["In fabrics"],
        "hair-care": ["In hair-care"],
        "skin-care": ["In skin-care"],
      })
      // What the admin had switched off stays off, in both places.
      expect([...after].filter(([, c]) => c.hidden).map(([h]) => h).sort()).toEqual(["bags", "mens-wear"])
      for (const parent of ["womens-wear", "mens-wear", "hair-and-skin"]) {
        expect([...after].filter(([, c]) => c.parent === parent).map(([h]) => h)).toEqual(CATEGORIES.filter((c) => c.parent === parent).map((c) => c.handle))
      }

      await run(sbmShopTwoLevels)
      expect(await tree()).toEqual(after)
    })

    it("changes nothing on a new database", async () => {
      await run(sbmCatalogueStructure)
      await run(sbmShopNavigation)
      const before = await tree()
      expect(before.size).toBe(CATEGORIES.length)
      await run(sbmShopTwoLevels)
      expect(await tree()).toEqual(before)
    })
  },
})
