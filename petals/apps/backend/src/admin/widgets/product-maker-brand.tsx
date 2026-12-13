import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Input, Text, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

/**
 * The maker's brand on each product page (board #204). Products keep their
 * own brand names; this is the name shoppers see and filter by.
 */
type Brand = { name: string; handle: string } | null

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json" } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = String(body?.message ?? "")
    throw new Error(/^Invalid request/i.test(msg) ? "Use letters, numbers, spaces and & ' . - only (up to 60)." : msg || "Something went wrong.")
  }
  return body as T
}

const ProductMakerBrand = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const client = useQueryClient()
  const key = ["sbm-maker-brand", product.id]
  const url = `/admin/v1/products/${product.id}/brand`
  const { data, isLoading, isError } = useQuery({ queryKey: key, queryFn: () => call<{ brand: Brand }>(url) })
  const [name, setName] = useState("")
  useEffect(() => setName(data?.brand?.name ?? ""), [data])
  const save = useMutation({
    mutationFn: (value: string | null) => call<{ brand: Brand }>(url, { method: "POST", body: JSON.stringify({ name: value }) }),
    onSuccess: (r) => {
      client.invalidateQueries({ queryKey: key })
      toast.success(r.brand ? `Brand set to ${r.brand.name}.` : "Brand removed.")
    },
    onError: (e) => toast.error((e as Error).message),
  })
  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <Heading level="h2">Brand</Heading>
      {isLoading || isError ? (
        <Text size="small" className="text-ui-fg-subtle">{isError ? "Couldn't load the brand. Refresh to try again." : "Loading…"}</Text>
      ) : (
        <>
          <Input placeholder="e.g. Fabindia" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} aria-label="Brand name" />
          <div className="flex justify-end gap-x-2">
            {data?.brand && (
              <Button size="small" variant="transparent" isLoading={save.isPending} onClick={() => save.mutate(null)}>
                Remove
              </Button>
            )}
            <Button size="small" variant="secondary" disabled={!name.trim() || name.trim() === data?.brand?.name} isLoading={save.isPending} onClick={() => save.mutate(name.trim())}>
              Save
            </Button>
          </div>
        </>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.side" })

export default ProductMakerBrand
