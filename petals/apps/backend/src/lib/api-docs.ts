import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

/**
 * Swagger page for our custom API (docs/api/openapi.json). On only on a
 * developer's machine (NODE_ENV development or test); every deployed
 * environment, staging included, needs API_DOCS_ENABLED=true, and then must
 * sit behind Cloudflare Access like the admin. The spec lists admin and
 * seller routes, so it isn't for the public internet.
 */
export function apiDocsEnabled() {
  const flag = process.env.API_DOCS_ENABLED
  if (flag === "true") return true
  if (flag === "false") return false
  return process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test"
}

let cached: string | null = null

/** The spec, read once: API_DOCS_SPEC_PATH, else docs/api/openapi.json at the repo root. */
export function readApiSpec(): string | null {
  if (cached) return cached
  const candidates = [process.env.API_DOCS_SPEC_PATH, path.resolve(process.cwd(), "../../../docs/api/openapi.json"), path.resolve(process.cwd(), "docs/api/openapi.json")]
  for (const p of candidates) {
    if (p && existsSync(p)) {
      cached = readFileSync(p, "utf8")
      return cached
    }
  }
  return null
}

// Only this exact package version may load (CSP below and SRI hashes).
const SWAGGER = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.36.0"

export const DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Selected by Mike · API</title>
<link rel="stylesheet" href="${SWAGGER}/swagger-ui.css" integrity="sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc" crossorigin="anonymous">
<style>body{margin:0}.note{font:14px/20px system-ui,sans-serif;padding:12px 20px;background:#1a1714;color:#f7f5f0}.note a{color:#f7f5f0}</style>
</head>
<body>
<p class="note">Our own routes (<code>/store/v1</code>, <code>/admin/v1</code>, <code>/seller/v1</code>). Medusa's built-in <code>/store</code> and <code>/admin</code> routes are documented at <a href="https://docs.medusajs.com/api/store">docs.medusajs.com</a>.</p>
<div id="ui"></div>
<script src="${SWAGGER}/swagger-ui-bundle.js" integrity="sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+" crossorigin="anonymous"></script>
<script src="/docs/ui.js"></script>
</body>
</html>`

// Kept out of the HTML so the page's CSP needs no inline scripts.
export const DOCS_JS = `window.ui = SwaggerUIBundle({ url: "/docs/openapi.json", dom_id: "#ui", deepLinking: true, tryItOutEnabled: false, supportedSubmitMethods: [] })`

export const DOCS_CSP = [
  "default-src 'none'",
  `script-src 'self' ${SWAGGER}/`,
  `style-src 'self' 'unsafe-inline' ${SWAGGER}/`,
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ")
