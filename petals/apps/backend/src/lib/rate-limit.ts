import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { timingSafeEqual } from "node:crypto"
import { isIP } from "node:net"
import { counterStore, type CounterStore } from "./counter-store"

/**
 * The visitor's IP. Seller Centre calls arrive from the storefront's server,
 * so they all share its IP; the storefront forwards the visitor's IP in
 * x-sbm-client-ip together with a shared secret (STOREFRONT_PROXY_SECRET),
 * and only then is that header believed. Otherwise the connection's IP.
 */
export function clientIp(req: MedusaRequest): string {
  const secret = process.env.STOREFRONT_PROXY_SECRET
  const sent = req.get?.("x-sbm-proxy-secret")
  const forwarded = req.get?.("x-sbm-client-ip")?.trim()
  if (secret && sent && forwarded && isIP(forwarded)) {
    const a = Buffer.from(sent)
    const b = Buffer.from(secret)
    if (a.length === b.length && timingSafeEqual(a, b)) return forwarded
  }
  return req.ip ?? "unknown"
}

/**
 * Fixed-window rate limit per visitor and route. Counters live in Valkey
 * when REDIS_URL is set, so every server shares them (board #191); in
 * memory otherwise.
 */
export function rateLimit({
  windowMs,
  max,
  name,
  key: keyOf = clientIp,
  store = counterStore("evict"),
}: {
  windowMs: number
  max: number
  name: string
  /** What to count by; defaults to the visitor's IP (clientIp). */
  key?: (req: MedusaRequest) => string
  store?: CounterStore
}) {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    // Integration tests share one process and IP; the limiter itself is unit tested.
    if (process.env.NODE_ENV === "test" && process.env.RATE_LIMIT_IN_TESTS !== "1") {
      return next()
    }
    const { count, resetInMs } = await store.hit(`rl:${name}:${keyOf(req)}`, windowMs)
    if (count > max) {
      res.setHeader("Retry-After", Math.ceil(resetInMs / 1000).toString())
      res.status(429).json({ type: "too_many_requests", message: "Too many attempts. Please wait a few minutes and try again." })
      return
    }
    next()
  }
}
