import "server-only"
import type { OrderTab } from "./orders"
import type { Standard } from "./performance"
import type { ReturnTab } from "./returns"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/dashboard (docs/api/openapi.json). */
export type DashboardTodo = {
  kind: "agreement" | "new_orders" | "returns" | "to_ship" | "sent_back" | "low_stock" | "package_size" | "drafts" | "health"
  title: string
  text: string
  product_id?: string
  urgent: boolean
}

export type Dashboard = {
  seller: { name: string; city: string | null; status: string }
  products: { total: number; draft: number; pending: number; live: number; sent_back: number; inactive: number }
  todos: DashboardTodo[]
  orders: Record<OrderTab, number>
  returns: Record<ReturnTab, number>
  /** Arrives with the payout ledger (#121); null until then. */
  next_payout: null
  standards: Standard[]
}

export async function getDashboard(): Promise<
  { state: "ok"; dashboard: Dashboard } | { state: "signed-out" } | { state: "expired" } | { state: "forbidden" } | { state: "error"; message: string }
> {
  const token = await getSellerToken()
  if (!token) return { state: "signed-out" }
  const res = await backend<{ dashboard: Dashboard }>("/seller/v1/dashboard", { token })
  if (res.ok) return { state: "ok", dashboard: res.data.dashboard }
  if (res.status === 401) return { state: "expired" }
  if (res.status === 403) return { state: "forbidden" }
  return { state: "error", message: res.message }
}
