#!/usr/bin/env node
// Fails when a custom API route (src/api/{store,admin,seller}/v1/**/route.ts)
// or one of its HTTP methods is missing from docs/api/openapi.json, or when the
// spec lists a route that no longer exists. Run: npm run check:openapi
import { readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const apiDir = join(here, "..", "src", "api")
const specPath = join(here, "..", "..", "..", "..", "docs", "api", "openapi.json")
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]

function routeFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return routeFiles(full)
    return name === "route.ts" ? [full] : []
  })
}

const actual = new Map()
for (const prefix of ["store", "admin", "seller"]) {
  const root = join(apiDir, prefix, "v1")
  try {
    statSync(root)
  } catch {
    continue
  }
  for (const file of routeFiles(root)) {
    const path =
      "/" +
      relative(apiDir, dirname(file))
        .split(sep)
        .map((seg) => seg.replace(/^\[(.+)\]$/, "{$1}"))
        .join("/")
    const source = readFileSync(file, "utf8")
    const methods = METHODS.filter((m) =>
      new RegExp(`export\\s+(async\\s+)?(function|const)\\s+${m}\\b`).test(source)
    )
    actual.set(path, methods.map((m) => m.toLowerCase()))
  }
}

const spec = JSON.parse(readFileSync(specPath, "utf8"))
const problems = []

if (!String(spec.openapi ?? "").startsWith("3.")) problems.push("openapi version must be 3.x")

for (const [path, methods] of actual) {
  for (const method of methods) {
    const op = spec.paths?.[path]?.[method]
    if (!op) {
      problems.push(`missing in spec: ${method.toUpperCase()} ${path}`)
      continue
    }
    if (!op.responses || !Object.keys(op.responses).length) problems.push(`no responses: ${method.toUpperCase()} ${path}`)
    if (!op.security) problems.push(`no security: ${method.toUpperCase()} ${path}`)
  }
}
for (const [path, item] of Object.entries(spec.paths ?? {})) {
  for (const method of Object.keys(item)) {
    if (!METHODS.includes(method.toUpperCase())) continue
    if (!actual.get(path)?.includes(method)) problems.push(`in spec but no route: ${method.toUpperCase()} ${path}`)
  }
}

const refs = JSON.stringify(spec).match(/"#\/components\/(schemas|responses)\/[^"]+"/g) ?? []
for (const raw of new Set(refs)) {
  const [, kind, name] = raw.slice(1, -1).split("/").slice(1)
  if (!spec.components?.[kind]?.[name]) problems.push(`broken $ref: ${raw}`)
}

if (problems.length) {
  console.error(`OpenAPI check failed (${problems.length}):\n- ${problems.join("\n- ")}`)
  process.exit(1)
}
const count = [...actual.values()].reduce((n, m) => n + m.length, 0)
console.log(`OpenAPI check passed: ${count} operations on ${actual.size} custom routes documented.`)
