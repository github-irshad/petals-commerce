/*
 * Smoke tests (#55): run inside the new release's network right after it starts. Any failure makes
 * deploy.sh put the previous release back. They only read, so they are safe on production.
 */
const BACKEND = process.env.SMOKE_BACKEND_URL || "http://server:9000"
const WORKER = process.env.SMOKE_WORKER_URL || "http://worker:9000"
const SHOP = process.env.SMOKE_SHOP_URL || "http://shop:8000"
const country = process.env.NEXT_PUBLIC_DEFAULT_REGION || "in"
const key = { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || "" }

const get = (url, headers = {}) => fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(30_000) })
async function expect(url, status, headers) {
  const res = await get(url, headers)
  if (res.status !== status) throw new Error(`${url} answered ${res.status}, not ${status}`)
  return res
}
const json = async (path) => (await expect(`${BACKEND}${path}`, 200, key)).json()

const checks = {
  "backend is up": () => expect(`${BACKEND}/health`, 200),
  "worker is up": () => expect(`${WORKER}/health`, 200),
  "database answers, and the shop's key works": async () => {
    const { regions } = await json("/store/regions")
    if (!regions.some((r) => r.countries?.some((c) => c.iso_2 === country))) throw new Error(`No region sells to "${country}"`)
  },
  "admin page loads": async () => {
    const res = await expect(`${BACKEND}/app`, 200)
    if (!(await res.text()).includes("<script")) throw new Error("/app has no admin in it")
  },
  "admin API is closed to strangers": () => expect(`${BACKEND}/admin/v1/sellers`, 401),
  "home page": async () => {
    const res = await expect(`${SHOP}/${country}`, 200)
    if (!res.headers.get("content-security-policy")) throw new Error("The security headers are missing")
    const hidden = /noindex/.test(res.headers.get("x-robots-tag") || "")
    if (hidden !== (process.env.SEARCH_INDEXING === "off")) throw new Error(`Search engines are ${hidden ? "kept out" : "let in"}, against SEARCH_INDEXING`)
  },
  "shop and product pages": async () => {
    await expect(`${SHOP}/${country}/store`, 200)
    const { products } = await json("/store/products?limit=1&fields=handle")
    if (!products.length) return "no product on sale yet, so no product page checked"
    await expect(`${SHOP}/${country}/products/${products[0].handle}`, 200)
  },
  "seller sign-in page": () => expect(`${SHOP}/${country}/seller/login`, 200),
  "unknown page says not found": () => expect(`${SHOP}/${country}/products/no-such-product-smoke-test`, 404),
}

const results = await Promise.all(
  Object.entries(checks).map(async ([name, run]) => {
    try {
      const note = await run()
      console.log(`ok    ${name}${typeof note === "string" ? ` (${note})` : ""}`)
      return true
    } catch (e) {
      console.error(`FAIL  ${name}: ${e.message}${e.cause?.message ? ` (${e.cause.message})` : ""}`)
      return false
    }
  })
)
process.exit(results.every(Boolean) ? 0 : 1)
