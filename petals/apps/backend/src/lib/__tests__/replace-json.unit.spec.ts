import { replaceJson } from "../replace-json"

describe("replaceJson", () => {
  it("marks keys that were left out as undefined, at every level", () => {
    const out = replaceJson({ a: 1, b: { c: 1, d: 2 }, e: [1, 2] }, { b: { c: 3 }, e: [1] })
    expect(out).toStrictEqual({ a: undefined, b: { c: 3, d: undefined }, e: [1] })
    expect(JSON.parse(JSON.stringify(out))).toEqual({ b: { c: 3 }, e: [1] })
  })

  it("passes anything that isn't an object over an object through", () => {
    expect(replaceJson(null, { a: 1 })).toEqual({ a: 1 })
    expect(replaceJson({ a: 1 }, null)).toBeNull()
    expect(replaceJson(["x"], ["y"])).toEqual(["y"])
    expect(replaceJson("x", "y")).toBe("y")
  })
})
