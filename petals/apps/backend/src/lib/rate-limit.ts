import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/**
 * Fixed-window rate limit per IP and route. In-memory, so it is per server
 * process: enough for local dev and one instance. Moves to Valkey with the
 * full auth rate limiting (board #36).
 */
export function rateLimit({
  windowMs,
  max,
  name,
  key: keyOf = (req) => req.ip ?? "unknown",
}: {
  windowMs: number
  max: number
  name: string
  /** What to count by; defaults to the client IP. Needs `trust proxy` set per environment. */
  key?: (req: MedusaRequest) => string
}) {
  const hits = new Map<string, { count: number; resetAt: number }>()
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    // Integration tests share one process and IP; the limiter itself is unit tested.
    if (process.env.NODE_ENV === "test" && process.env.RATE_LIMIT_IN_TESTS !== "1") {
      return next()
    }
    const now = Date.now()
    const key = `${name}:${keyOf(req)}`
    const entry = hits.get(key)
    if (!entry || entry.resetAt <= now) {
      hits.delete(key)
      if (hits.size >= 10_000) {
        // Hard size limit: evict the oldest entry (Map keeps insertion order).
        const oldest = hits.keys().next().value
        if (oldest !== undefined) hits.delete(oldest)
      }
      hits.set(key, { count: 1, resetAt: now + windowMs })
      return next()
    }
    entry.count += 1
    if (entry.count > max) {
      res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000).toString())
      res.status(429).json({ type: "too_many_requests", message: "Too many attempts. Please wait a few minutes and try again." })
      return
    }
    next()
  }
}
