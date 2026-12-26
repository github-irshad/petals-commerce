import "server-only"
import { headers as requestHeaders } from "next/headers"
import { isIP } from "node:net"

/**
 * The visitor's IP, sent to the backend with a shared secret so its rate
 * limits count per visitor instead of per storefront server. Only read from
 * the one header our own edge sets and overwrites, named per environment in
 * CLIENT_IP_HEADER (e.g. "cf-connecting-ip" behind Cloudflare). Headers a
 * visitor can send themselves are never trusted; without the setting
 * nothing is forwarded.
 */
export async function forwardedClient(): Promise<Record<string, string>> {
  const secret = process.env.STOREFRONT_PROXY_SECRET
  const header = process.env.CLIENT_IP_HEADER?.trim().toLowerCase()
  if (!secret || !header) return {}
  try {
    const h = await requestHeaders()
    const ip = (h.get(header) ?? "").trim()
    return isIP(ip) ? { "x-sbm-proxy-secret": secret, "x-sbm-client-ip": ip } : {}
  } catch {
    return {}
  }
}

/**
 * The visitor's browser, sent when they sign in so the backend can name the
 * device in "Where you're signed in" (#206). It keeps only a label such as
 * "Chrome on Android".
 */
export async function forwardedDevice(): Promise<Record<string, string>> {
  try {
    const ua = ((await requestHeaders()).get("user-agent") ?? "").replace(/[^\x20-\x7e]/g, "").slice(0, 400)
    return ua ? { "x-sbm-client-ua": ua } : {}
  } catch {
    return {}
  }
}
