import diagnostics from "node:diagnostics_channel"
import type { IncomingMessage, ServerResponse } from "node:http"

/*
 * Security headers and the start-up check (board #50). Both start from
 * src/api/middlewares.ts, which loads whenever the HTTP server does.
 */

const local = (env: NodeJS.ProcessEnv) => env.NODE_ENV === "development" || env.NODE_ENV === "test"

const originOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).origin : ""
  } catch {
    return ""
  }
}

/** Nothing on an API answer may load, run or be framed. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

/** The built admin loads only its own files; Vite's development admin needs inline scripts and eval, so there only framing and plugins are closed. */
export function adminCsp(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NODE_ENV === "development") return "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
  const media = originOf(env.MEDIA_STORAGE_PUBLIC_URL)
  const backend = originOf(env.MEDUSA_BACKEND_URL)
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${media ? ` ${media}` : ""}`,
    "font-src 'self' data:",
    `connect-src 'self'${backend ? ` ${backend}` : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ")
}

/** Headers for one request; a route that sets its own (files, /docs) wins. */
export function securityHeaders(path: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const admin = path === "/app" || path.startsWith("/app/") || path.startsWith("/app?")
  return {
    "Content-Security-Policy": admin ? adminCsp(env) : API_CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": admin ? "strict-origin-when-cross-origin" : "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    // Browsers ignore it over plain http, so a local production run is not affected.
    ...(local(env) ? {} : { "Strict-Transport-Security": "max-age=31536000" }),
  }
}

const STARTED = Symbol.for("sbm.security-headers")

/**
 * Puts the headers on every answer of this process, errors included. Medusa
 * mounts the admin before our middlewares, so a middleware would miss it;
 * Node's own request channel runs before any of them.
 */
export function startSecurityHeaders() {
  const g = globalThis as Record<symbol, unknown>
  if (g[STARTED]) return
  g[STARTED] = true
  diagnostics.subscribe("http.server.request.start", (message) => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse }
    for (const [name, value] of Object.entries(securityHeaders(request.url ?? "/"))) response.setHeader(name, value)
  })
}

const CORS = ["STORE_CORS", "ADMIN_CORS", "AUTH_CORS"] as const

/**
 * What is wrong with this environment's settings, in words. Empty on a
 * developer's machine and in tests. Never prints a value: some are secrets.
 */
export function configProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  if (local(env)) return []
  const problems: string[] = []
  for (const key of ["JWT_SECRET", "COOKIE_SECRET"]) {
    const v = env[key] ?? ""
    if (v.length < 32 || /supersecret/i.test(v)) problems.push(`${key} must be a random value of at least 32 characters (openssl rand -hex 32).`)
  }
  if (env.JWT_SECRET && env.JWT_SECRET === env.COOKIE_SECRET) problems.push("JWT_SECRET and COOKIE_SECRET must be different.")
  for (const key of CORS) {
    const origins = (env[key] ?? "").split(",").map((o) => o.trim())
    if (origins.some((o) => !o)) problems.push(`${key} must list our own addresses for this environment, separated by commas.`)
    for (const o of origins.filter(Boolean)) {
      let u: URL | null = null
      try {
        u = new URL(o)
      } catch {
        // Not an address: "*", a /pattern/ or a typo.
      }
      const here = u?.hostname === "localhost" || u?.hostname === "127.0.0.1"
      if (!u || u.origin !== o || !(u.protocol === "https:" || (here && u.protocol === "http:"))) problems.push(`${key} may only hold exact https addresses, without patterns, paths or "*".`)
      else if (u.hostname.endsWith("medusajs.com")) problems.push(`${key} still allows Medusa's documentation site; remove it.`)
    }
  }
  return Array.from(new Set(problems))
}

/** Refuses to serve with unsafe settings. */
export function assertSafeConfig(env: NodeJS.ProcessEnv = process.env) {
  const problems = configProblems(env)
  if (problems.length) throw new Error(`Unsafe settings, not starting:\n- ${problems.join("\n- ")}`)
}
