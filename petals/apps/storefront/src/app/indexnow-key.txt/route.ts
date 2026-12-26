/*
 * IndexNow (board #59): search engines read this file to check that a "these
 * pages changed" message really comes from us. The backend sends the messages
 * with the same INDEXNOW_KEY. Not set: no such page.
 */
export const dynamic = "force-dynamic"

export function GET() {
  const key = process.env.INDEXNOW_KEY ?? ""
  if (!/^[A-Za-z0-9-]{8,128}$/.test(key)) return new Response("Not found\n", { status: 404 })
  return new Response(key, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
