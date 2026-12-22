import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Sellers for the admin product screens (board #192). */
export type SellerOption = { id: string; display_name: string; handle: string; status: string; cod_allowed?: boolean }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = String(body?.message ?? "")
    throw new Error(/^Invalid request/i.test(msg) ? "Some values aren't in the right format. Check the highlighted fields." : msg || "Something went wrong. Please try again.")
  }
  return body as T
}

export const useSellers = (q: string) =>
  useQuery({
    queryKey: ["sbm-sellers", q],
    queryFn: () => call<{ sellers: SellerOption[] }>(`/admin/v1/sellers?limit=50${q ? `&q=${encodeURIComponent(q)}` : ""}`),
  })

export const useProductSeller = (productId: string) =>
  useQuery({
    queryKey: ["sbm-product-seller", productId],
    queryFn: () => call<{ seller: SellerOption | null }>(`/admin/v1/products/${productId}/seller`),
  })

/** Cash on delivery for all of one seller's products (#89). */
export function useSetSellerCod(productId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sellerId, cod_allowed }: { sellerId: string; cod_allowed: boolean }) =>
      call<{ seller: SellerOption }>(`/admin/v1/sellers/${sellerId}/cod`, { method: "POST", body: JSON.stringify({ cod_allowed }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-product-seller", productId] }),
  })
}

export function useSetProductSeller(productId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (sellerId: string) =>
      call<{ seller: SellerOption }>(`/admin/v1/products/${productId}/seller`, { method: "POST", body: JSON.stringify({ seller_id: sellerId }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-product-seller", productId] }),
  })
}

export const useBrandChannels = () =>
  useQuery({
    queryKey: ["sbm-brand-channels"],
    queryFn: async () => {
      const r = await call<{ brand_configs: { name: string; sales_channel: { id: string; name: string } | null }[] }>("/admin/v1/brand-configs")
      return r.brand_configs.filter((b) => b.sales_channel).map((b) => ({ brand: b.name, id: b.sales_channel!.id }))
    },
  })

export type NewProduct = {
  seller_id: string
  sales_channel_id: string
  title: string
  subtitle: string
  description: string
  sku: string
  price: number
}

/** Creates a draft product for the seller with one variant; options, photos and more are added on the product page. */
export function useCreateSellerProduct() {
  return useMutation({
    mutationFn: (p: NewProduct) =>
      call<{ product: { id: string } }>("/admin/products", {
        method: "POST",
        body: JSON.stringify({
          title: p.title,
          subtitle: p.subtitle || undefined,
          description: p.description || undefined,
          status: "draft",
          sales_channels: [{ id: p.sales_channel_id }],
          options: [{ title: "Size", values: ["One size"] }],
          variants: [
            {
              title: "One size",
              sku: p.sku || undefined,
              options: { Size: "One size" },
              prices: [{ currency_code: "inr", amount: p.price }],
            },
          ],
          additional_data: { seller_id: p.seller_id },
        }),
      }),
  })
}
