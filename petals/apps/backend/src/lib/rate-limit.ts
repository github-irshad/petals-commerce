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
 * What a rate limit counts by: an IPv4 address as is, an IPv6 address by
 * its /64 (one home or server owns a whole /64 and could otherwise use a
 * fresh address for every try). IPv4-mapped IPv6 counts as the IPv4.
 */
export function ipBucket(ip: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)
  if (mapped && isIP(mapped[1]) === 4) return mapped[1]
  if (isIP(ip) !== 6) return ip
  const [head, tail = ""] = ip.toLowerCase().split("::")
  const left = head ? head.split(":") : []
  const right = ip.includes("::") ? (tail ? tail.split(":") : []) : []
  const groups = ip.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`
}

/** The visitor's rate-limit key: clientIp grouped by ipBucket. */
export const visitorKey = (req: MedusaRequest) => ipBucket(clientIp(req))

/**
 * The signed-in login's rate-limit key, so a second-step code can't be
 * guessed from many IPs at once; the visitor's IP when not signed in.
 */
export const loginKey = (req: MedusaRequest) => {
  const id = (req as { auth_context?: { auth_identity_id?: string } }).auth_context?.auth_identity_id
  return id ? `identity:${id}` : visitorKey(req)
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
  key: keyOf = visitorKey,
  store = counterStore("evict"),
}: {
  windowMs: number
  max: number
  name: string
  /** What to count by; defaults to the visitor's IP, IPv6 by /64 (visitorKey). */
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
