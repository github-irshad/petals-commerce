/*
 * Load test of the shop's API (#51): browse, open a product, add to the bag.
 * Run with k6; docs/load-test.md has the commands. The thresholds below are
 * the response-time budget: k6 exits with an error when one is missed.
 *
 *   BASE_URL         backend, default http://localhost:9000
 *   PUBLISHABLE_KEY  the brand's publishable key
 *   PROXY_SECRET     the backend's STOREFRONT_PROXY_SECRET, so each visit counts as its own visitor
 *   RATE             visits started per second, default 5 (one visit is 11 requests)
 *   DURATION         default 40s
 *   ALLOW_REMOTE     must be "true" for anything but this computer
 */
import http from "k6/http"
import { check, fail } from "k6"
import exec from "k6/execution"

const BASE = (__ENV.BASE_URL || "http://localhost:9000").replace(/\/$/, "")
const RATE = Number(__ENV.RATE || 5)

// Milliseconds, 95th percentile, per kind of request.
const BUDGET = { list: 500, search: 500, product: 300, delivery: 300, bag: 800 }

export const options = {
  scenarios: {
    visits: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: __ENV.DURATION || "40s",
      preAllocatedVUs: RATE * 4,
      maxVUs: RATE * 20,
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    dropped_iterations: ["count==0"],
    ...Object.fromEntries(Object.entries(BUDGET).map(([kind, ms]) => [`http_req_duration{kind:${kind}}`, [`p(95)<${ms}`]])),
  },
  summaryTrendStats: ["med", "p(95)", "p(99)", "max"],
}

const headers = (visitor) => ({
  "content-type": "application/json",
  "x-publishable-api-key": __ENV.PUBLISHABLE_KEY,
  ...(__ENV.PROXY_SECRET ? { "x-sbm-proxy-secret": __ENV.PROXY_SECRET, "x-sbm-client-ip": visitor } : {}),
})

/** A different documentation-only style address for each visit. */
const visitorIp = (n) => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`
const pick = (list) => list[Math.floor(Math.random() * list.length)]

export function setup() {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|host\.docker\.internal)(:\d+)?$/.test(BASE) && __ENV.ALLOW_REMOTE !== "true") {
    fail("BASE_URL is not this computer. Set ALLOW_REMOTE=true only for a test environment, never the live shop.")
  }
  const get = (path) => {
    const res = http.get(`${BASE}${path}`, { headers: headers("10.255.255.1") })
    if (res.status !== 200) fail(`${path} answered ${res.status}: ${String(res.body).slice(0, 200)}`)
    return res.json()
  }
  const region = get("/store/regions").regions.find((r) => r.currency_code === "inr")
  const categories = get("/store/product-categories?fields=id&limit=50").product_categories.map((c) => c.id)
  const { products, count } = get(`/store/products?region_id=${region.id}&limit=50&fields=id,handle,variants.id`)
  if (!products.length) fail("No products: run the demo script first.")
  console.log(`${count} products, ${categories.length} categories, ${RATE} visits a second`)
  return { region: region.id, categories, products: products.map((p) => ({ id: p.id, handle: p.handle, variant: p.variants[0].id })) }
}

export default function (shop) {
  const params = (kind, name) => ({ headers: headers(visitorIp(exec.scenario.iterationInTest + 1)), tags: { kind, name } })
  const ok = (res) => check(res, { answered: (r) => r.status === 200 })
  const get = (path, kind, name) => {
    const res = http.get(`${BASE}${path}`, params(kind, name))
    ok(res)
    return res
  }
  const post = (path, body, kind, name) => {
    const res = http.post(`${BASE}${path}`, JSON.stringify(body), params(kind, name))
    ok(res)
    return res
  }
  const product = pick(shop.products)

  get("/store/v1/products?limit=24", "list", "shop page")
  get(`/store/v1/products?limit=24&category_id=${pick(shop.categories)}`, "list", "category page")
  get(`/store/v1/products?limit=24&q=${pick(["kurta", "leather", "oil", "silk"])}`, "search", "search")

  get(`/store/products?handle=${product.handle}&region_id=${shop.region}&fields=*variants.calculated_price,*variants.options,*images,+metadata`, "product", "product")
  get(`/store/v1/products/${product.id}/curation`, "product", "product extras")
  get(`/store/v1/products/${product.id}/attributes`, "product", "product attributes")
  get(`/store/v1/products/${product.id}/delivery?pincode=560001`, "delivery", "delivery check")

  const cart = post("/store/carts", { region_id: shop.region }, "bag", "new bag")
  if (cart.status !== 200) return
  const id = cart.json("cart.id")
  post(`/store/carts/${id}/line-items`, { variant_id: product.variant, quantity: 1 }, "bag", "add to bag")
  get(`/store/carts/${id}`, "bag", "open bag")
  get(`/store/v1/carts/${id}/delivery?pincode=560001`, "delivery", "bag delivery")
}
