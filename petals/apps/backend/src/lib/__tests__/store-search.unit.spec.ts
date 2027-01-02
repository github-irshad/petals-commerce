import { distance, nearest, searchWords, singular } from "../store-search"

it("splits what was typed into the words that matter", () => {
  expect(searchWords("  Linen SHIRTS for the men's wardrobe ")).toEqual(["linen", "shirts", "men", "wardrobe"])
  expect(searchWords("t-shirt 2 linen linen")).toEqual(["shirt", "2", "linen"])
  expect(searchWords("for the")).toEqual(["for", "the"])
  expect(searchWords("%_ .*(")).toEqual([])
  expect(searchWords("മുണ്ട്")).toEqual(["മുണ്ട്"])
  expect(searchWords(Array.from({ length: 20 }, (_, i) => `w${i}`).join(" "))).toHaveLength(8)
})

it("takes the plural off", () => {
  expect(["shirts", "dresses", "accessories", "brushes", "dress", "bag", "kurtas", "oil"].map(singular)).toEqual(["shirt", "dress", "accessory", "brush", "dress", "bag", "kurta", "oil"])
})

it("counts a swap of two letters as one mistake", () => {
  expect(distance("shrit", "shirt", 2)).toBe(1)
  expect(distance("lether", "leather", 2)).toBe(1)
  expect(distance("kurta", "saree", 2)).toBe(3)
})

it("corrects a word only to one that is close, and prefers the common one", () => {
  const known = [{ word: "shirt", uses: 3 }, { word: "skirt", uses: 1 }, { word: "leather", uses: 2 }, { word: "kolhapuri", uses: 1 }, { word: "accessories", uses: 1 }]
  expect(nearest("shrit", known)).toBe("shirt")
  expect(nearest("shrits", known)).toBe("shirt")
  expect(nearest("kolapurri", known)).toBe("kolhapuri")
  expect(nearest("accesories", known)).toBe("accessory")
  expect(nearest("sweater", known)).toBeNull()
  // Too short, or a number: no guessing.
  expect(nearest("shrt", known)).toBeNull()
  expect(nearest("shir7", known)).toBeNull()
})
