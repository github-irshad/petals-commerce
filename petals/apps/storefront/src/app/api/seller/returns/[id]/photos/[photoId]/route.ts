import { NextRequest, NextResponse } from "next/server"
import { forwardedClient } from "@lib/forwarded-client"
import { getSellerToken } from "@lib/seller/session"

/** GET /api/seller/returns/:id/photos/:photoId: a photo on the seller's own return (#127). Never cached. */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const { id, photoId } = await params
  if (!/^rreq_[A-Za-z0-9]{1,60}$/.test(id) || !/^rpho_[A-Za-z0-9]{1,60}$/.test(photoId)) return new NextResponse(null, { status: 404 })
  const token = await getSellerToken()
  if (!token) return new NextResponse(null, { status: 401 })
  try {
    const res = await fetch(`${BASE}/seller/v1/returns/${id}/photos/${photoId}`, { headers: { authorization: `Bearer ${token}`, ...(await forwardedClient()) }, cache: "no-store", signal: AbortSignal.timeout(15_000) })
    if (!res.ok) return new NextResponse(null, { status: res.status === 401 ? 401 : 404 })
    return new NextResponse(await res.arrayBuffer(), {
      headers: { "content-type": "image/webp", "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" },
    })
  } catch {
    return new NextResponse(null, { status: 502 })
  }
}
