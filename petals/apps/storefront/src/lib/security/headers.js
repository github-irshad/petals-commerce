/*
 * Security headers for the storefront and Seller Centre (board #50). Plain
 * JavaScript because next.config.js reads it too; src/middleware.ts uses the
 * Seller Centre policy.
 */

const isDev = process.env.NODE_ENV === "development"

/** @param {string | undefined} url */
const originOf = (url) => {
  try {
    return url ? new URL(url).origin : ""
  } catch {
    return ""
  }
}

// Browsers never call the backend themselves; in development it serves photos kept on disk.
// Written out in full: Next only fills in NEXT_PUBLIC_ names it can see.
const backend = isDev && originOf(process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL)
const media = process.env.NEXT_PUBLIC_MEDIA_HOSTNAME ? `https://${process.env.NEXT_PUBLIC_MEDIA_HOSTNAME}` : ""

const TURNSTILE = "https://challenges.cloudflare.com"
const RAZORPAY = "https://*.razorpay.com"

// Photos come from our media address. Without one set (local MinIO, demo photos) any https address will do.
const images = media || `https:${isDev ? " http://localhost:* http://127.0.0.1:*" : ""}`

/** @param {(string | false)[]} parts */
const line = (...parts) => parts.filter(Boolean).join(" ")

/** @param {{ scripts: string, razorpay?: boolean }} options */
const policy = ({ scripts, razorpay = false }) => {
  const pay = razorpay && RAZORPAY
  return [
    "default-src 'self'",
    line("script-src", scripts, isDev && "'unsafe-eval'"),
    "style-src 'self' 'unsafe-inline'",
    line("img-src 'self' data: blob:", images, backend, pay),
    "font-src 'self'",
    line("connect-src 'self'", backend, TURNSTILE, pay, isDev && "ws:"),
    line("frame-src", TURNSTILE, pay),
    line("form-action 'self'", pay),
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join("; ")
}

/**
 * Shop pages are cached and served to everyone, so they can't carry a
 * per-request nonce: inline scripts stay allowed, but only our own files,
 * Turnstile and Razorpay can be loaded, and nothing can frame us or take a
 * form elsewhere.
 */
const shopCsp = policy({ scripts: `'self' 'unsafe-inline' ${TURNSTILE} ${RAZORPAY}`, razorpay: true })

/**
 * Seller Centre is never cached: only scripts carrying this request's nonce run.
 * @param {string} nonce
 */
const sellerCsp = (nonce) => policy({ scripts: `'self' 'nonce-${nonce}' 'strict-dynamic'` })

const commonHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: 'camera=(), microphone=(), geolocation=(), usb=(), payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com")' },
  // Payment pages may open bank windows, so pop-ups keep working.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
]

module.exports = { shopCsp, sellerCsp, commonHeaders }
