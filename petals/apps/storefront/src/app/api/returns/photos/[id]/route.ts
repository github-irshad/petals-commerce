import { NextRequest, NextResponse } from "next/server"
import { getAuthHeaders } from "@lib/data/cookies"

/** GET /api/returns/photos/:id: the shopper's own return photo, for the preview (#183). Never cached. */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^rpho_[A-Za-z0-9]{1,60}$/.test(id)) return new NextResponse(null, { status: 404 })
  const auth = await getAuthHeaders()
  if (!("authorization" in auth)) return new NextResponse(null, { status: 401 })
  try {
    const res = await fetch(`${BASE}/store/v1/return-photos/${id}`, { headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...auth }, cache: "no-store", signal: AbortSignal.timeout(15_000) })
    if (!res.ok) return new NextResponse(null, { status: res.status === 401 ? 401 : 404 })
    return new NextResponse(await res.arrayBuffer(), { headers: { "content-type": "image/webp", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } })
  } catch {
    return new NextResponse(null, { status: 502 })
  }
}
