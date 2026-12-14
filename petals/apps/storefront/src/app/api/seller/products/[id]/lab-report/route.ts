import { NextRequest, NextResponse } from "next/server"
import { backend, getSellerToken } from "@lib/seller/session"

/**
 * POST /api/seller/products/:id/lab-report: passes the lab report details
 * and PDF to the backend with the seller's session (#109). The backend
 * checks the PDF's bytes, encrypts and stores it privately.
 */
const MAX_BYTES = 10 * 1024 * 1024
const ID = /^prod_[0-9A-Z]{10,40}$/
const FIELDS = ["lab_name", "nabl_certificate_no", "report_date", "batch_no"] as const

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const origin = req.headers.get("origin")
  const site = req.headers.get("sec-fetch-site")
  if (origin !== req.nextUrl.origin || (site !== null && site !== "same-origin")) {
    return NextResponse.json({ ok: false, message: "This request isn't allowed." }, { status: 403 })
  }
  if (!ID.test(id)) return NextResponse.json({ ok: false, message: "Product not found." }, { status: 404 })
  const token = await getSellerToken()
  if (!token) return NextResponse.json({ ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }, { status: 401 })
  const length = Number(req.headers.get("content-length") ?? NaN)
  if (!Number.isFinite(length) || length <= 0) return NextResponse.json({ ok: false, message: "We couldn't read that upload." }, { status: 411 })
  if (length > MAX_BYTES + 64 * 1024) return NextResponse.json({ ok: false, message: "The report can be up to 10 MB." }, { status: 413 })
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't read that upload." }, { status: 400 })
  }
  const file = form.get("file")
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ ok: false, message: "Attach the lab report PDF." }, { status: 400 })
  const out = new FormData()
  for (const k of FIELDS) {
    const v = form.get(k)
    if (typeof v !== "string" || !v.trim()) return NextResponse.json({ ok: false, message: "Fill in all the lab report details." }, { status: 400 })
    out.set(k, v.trim().slice(0, 120))
  }
  // Optional key results, a JSON list checked again by the backend (#151).
  const results = form.get("results")
  if (typeof results === "string" && results.length) {
    if (results.length > 2000) return NextResponse.json({ ok: false, message: "Too many test results." }, { status: 400 })
    out.set("results", results)
  }
  out.set("file", file, "report")
  const res = await backend(`/seller/v1/products/${id}/lab-report`, { token, form: out })
  if (!res.ok) return NextResponse.json({ ok: false, sessionExpired: res.status === 401, message: res.message }, { status: res.status || 502 })
  return NextResponse.json({ ok: true })
}
