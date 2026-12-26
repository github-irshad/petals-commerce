import { shopAddress } from "../search-notice"
import { indexNow } from "../search-notice/indexnow"

describe("search notices (#59)", () => {
  const realFetch = global.fetch
  afterEach(() => {
    global.fetch = realFetch
  })

  it("only takes a public https shop address", () => {
    expect(shopAddress("https://www.selectedbymike.in/in/")).toEqual({ origin: "https://www.selectedbymike.in", base: "https://www.selectedbymike.in/in", host: "selectedbymike.in" })
    expect(shopAddress("http://localhost:8000/in")).toBeNull()
    expect(shopAddress("")).toBeNull()
  })

  it("is off without a valid key", () => {
    expect(indexNow(undefined)).toBeNull()
    expect(indexNow("short")).toBeNull()
    expect(indexNow("has spaces in it")).toBeNull()
  })

  it("sends the pages with the key's address, and fails on a refusal", async () => {
    const calls: [string, RequestInit][] = []
    let status = 202
    global.fetch = (async (url: string, init: RequestInit) => {
      calls.push([url, init])
      return { status }
    }) as never
    const notifier = indexNow("0123456789abcdef")!
    await notifier.submit("https://selectedbymike.in", ["https://selectedbymike.in/in/products/a"])
    expect(calls[0][0]).toBe("https://api.indexnow.org/indexnow")
    expect(JSON.parse(calls[0][1].body as string)).toEqual({
      host: "selectedbymike.in",
      key: "0123456789abcdef",
      keyLocation: "https://selectedbymike.in/indexnow-key.txt",
      urlList: ["https://selectedbymike.in/in/products/a"],
    })
    expect(calls[0][1].signal).toBeDefined()
    status = 403
    await expect(notifier.submit("https://selectedbymike.in", ["https://selectedbymike.in/in/products/a"])).rejects.toThrow("403")
  })
})
