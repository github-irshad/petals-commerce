import Redis from "ioredis"

/**
 * Time-window counters for rate limits and the login step-up (board #191).
 * With REDIS_URL set they live in Valkey, so every server and worker shares
 * them and they survive a restart; otherwise (and in tests) in memory.
 * If Valkey is unreachable, counting falls back to memory for that call so
 * sign-in keeps working; it never fails open to "unlimited".
 */
export type Hit = { count: number; resetInMs: number }

export interface CounterStore {
  /** Count one more in the window; starts the window on the first hit. */
  hit(key: string, windowMs: number): Promise<Hit>
  /** Give back one (e.g. a request that didn't count). */
  undo(key: string): Promise<void>
  clear(key: string): Promise<void>
}

const MAX_KEYS = 10_000

/** Bounded in-memory store. When full of live keys: "evict" drops the oldest, "refuse" reports an over-limit count. */
export class MemoryCounterStore implements CounterStore {
  private hits = new Map<string, { count: number; resetAt: number }>()
  constructor(private whenFull: "evict" | "refuse" = "evict") {}

  async hit(key: string, windowMs: number): Promise<Hit> {
    const now = Date.now()
    const entry = this.hits.get(key)
    if (entry && entry.resetAt > now) {
      entry.count += 1
      return { count: entry.count, resetInMs: entry.resetAt - now }
    }
    this.hits.delete(key)
    if (this.hits.size >= MAX_KEYS) {
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k)
    }
    if (this.hits.size >= MAX_KEYS) {
      if (this.whenFull === "refuse") return { count: Number.MAX_SAFE_INTEGER, resetInMs: windowMs }
      const oldest = this.hits.keys().next().value
      if (oldest !== undefined) this.hits.delete(oldest)
    }
    this.hits.set(key, { count: 1, resetAt: now + windowMs })
    return { count: 1, resetInMs: windowMs }
  }

  async undo(key: string) {
    const entry = this.hits.get(key)
    if (entry && entry.count > 0) entry.count -= 1
  }

  async clear(key: string) {
    this.hits.delete(key)
  }
}

// INCR and start the window on the first hit, atomically.
const HIT_SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local t = redis.call('PTTL', KEYS[1])
if t < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); t = tonumber(ARGV[1]) end
return {c, t}
`
// Decrement without going below zero or creating a key.
const UNDO_SCRIPT = `
local c = tonumber(redis.call('GET', KEYS[1]) or '0')
if c > 0 then redis.call('DECR', KEYS[1]) end
return 0
`

export class RedisCounterStore implements CounterStore {
  constructor(private redis: Redis, private fallback: CounterStore, private prefix = "sbm:counter:") {}

  async hit(key: string, windowMs: number): Promise<Hit> {
    try {
      const [count, ttl] = (await this.redis.eval(HIT_SCRIPT, 1, this.prefix + key, String(windowMs))) as [number, number]
      return { count: Number(count), resetInMs: Number(ttl) }
    } catch {
      return this.fallback.hit(key, windowMs)
    }
  }

  async undo(key: string) {
    try {
      await this.redis.eval(UNDO_SCRIPT, 1, this.prefix + key)
    } catch {
      await this.fallback.undo(key)
    }
  }

  async clear(key: string) {
    try {
      await this.redis.del(this.prefix + key)
    } catch {
      await this.fallback.clear(key)
    }
  }
}

let shared: Redis | null | undefined

/** One Valkey connection for counters, or null without REDIS_URL (and in tests). */
function sharedRedis(): Redis | null {
  if (shared !== undefined) return shared
  const url = process.env.REDIS_URL
  shared =
    url && process.env.NODE_ENV !== "test"
      ? new Redis(url, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          // Every external call has a timeout (CLAUDE.md).
          connectTimeout: 2_000,
          commandTimeout: 500,
          enableOfflineQueue: false,
        })
      : null
  shared?.on("error", () => {
    // Counted in memory until Valkey is back; errors surface per call.
  })
  return shared
}

export function counterStore(whenFull: "evict" | "refuse" = "evict"): CounterStore {
  const memory = new MemoryCounterStore(whenFull)
  const redis = sharedRedis()
  if (!redis) return memory
  void redis.connect().catch(() => undefined)
  return new RedisCounterStore(redis, memory)
}
