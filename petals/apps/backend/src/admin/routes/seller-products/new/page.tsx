import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Button, Container, CurrencyInput, Heading, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { FormEvent, useEffect, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { SellerSelect } from "../../../components/seller-select"
import { useBrandChannels, useCreateSellerProduct } from "../../../lib/sellers"

/**
 * /app/seller-products/new: add a product for a seller (board #192). Every
 * product must belong to a seller, so the stock "Create" form can't be used;
 * this makes a draft with one variant, then opens the full product page for
 * photos, options and details. It goes live only through the review queue.
 */
const NewSellerProductPage = () => {
  const navigate = useNavigate()
  const channels = useBrandChannels()
  const create = useCreateSellerProduct()
  const [v, setV] = useState({ seller_id: "", sales_channel_id: "", title: "", subtitle: "", description: "", sku: "", price: "" })
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    const list = channels.data ?? []
    if (list.length === 1 && !v.sales_channel_id) setV((p) => ({ ...p, sales_channel_id: list[0].id }))
  }, [channels.data, v.sales_channel_id])

  const check = () => {
    const e: Record<string, string> = {}
    if (!v.seller_id) e.seller = "Choose the seller."
    if (!v.sales_channel_id) e.sales_channel = "Choose the brand."
    if (!v.title.trim()) e.title = "Enter the product name."
    if (v.title.trim().length > 200) e.title = "Keep it under 200 characters."
    const price = Number(v.price)
    if (!v.price || !Number.isFinite(price) || price <= 0) e.price = "Enter the selling price in rupees, e.g. 2490."
    if (v.sku && !/^[A-Za-z0-9._-]{1,60}$/.test(v.sku)) e.sku = "Use letters, numbers, dots, dashes or underscores."
    return e
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const errs = check()
    setErrors(errs)
    if (Object.keys(errs).length) return
    create.mutate(
      { ...v, title: v.title.trim(), subtitle: v.subtitle.trim(), description: v.description.trim(), sku: v.sku.trim(), price: Number(v.price) },
      {
        onSuccess: (r) => {
          toast.success("Draft created. Add photos and details, then send it for review.")
          navigate(`/products/${r.product.id}`)
        },
        onError: (err) => toast.error((err as Error).message),
      }
    )
  }

  const err = (k: string) => errors[k] && <Text size="small" className="text-ui-fg-error">{errors[k]}</Text>

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-y-3">
      <Container className="flex flex-col gap-y-1 px-6 py-4">
        <Link to="/products" className="text-ui-fg-subtle text-small">← Products</Link>
        <Heading level="h1">Add a product for a seller</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Creates a draft with one size and price. Add photos, sizes and details on the product page next. It goes live only after review.
        </Text>
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <SellerSelect value={v.seller_id} onChange={(id) => setV({ ...v, seller_id: id })} error={errors.seller} />
        {(channels.data?.length ?? 0) > 1 && (
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">Brand</Label>
            <Select value={v.sales_channel_id} onValueChange={(id) => setV({ ...v, sales_channel_id: id })}>
              <Select.Trigger><Select.Value placeholder="Choose the brand" /></Select.Trigger>
              <Select.Content>
                {channels.data!.map((c) => <Select.Item key={c.id} value={c.id}>{c.brand}</Select.Item>)}
              </Select.Content>
            </Select>
            {err("sales_channel")}
          </div>
        )}
        {channels.isError && <Text size="small" className="text-ui-fg-error">Couldn't load brands.</Text>}
      </Container>

      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <Label htmlFor="title" size="small" weight="plus">Product name</Label>
          <Input id="title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} aria-invalid={!!errors.title} />
          {err("title")}
        </div>
        <div className="flex flex-col gap-y-1">
          <Label htmlFor="subtitle" size="small" weight="plus">Subtitle (optional)</Label>
          <Input id="subtitle" value={v.subtitle} onChange={(e) => setV({ ...v, subtitle: e.target.value })} />
        </div>
        <div className="flex flex-col gap-y-1">
          <Label htmlFor="description" size="small" weight="plus">Description (optional)</Label>
          <Textarea id="description" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="price" size="small" weight="plus">Price (₹, tax included)</Label>
            <CurrencyInput id="price" symbol="₹" code="inr" value={v.price} onValueChange={(val) => setV({ ...v, price: val ?? "" })} aria-invalid={!!errors.price} />
            {err("price")}
          </div>
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="sku" size="small" weight="plus">SKU (optional)</Label>
            <Input id="sku" value={v.sku} onChange={(e) => setV({ ...v, sku: e.target.value })} aria-invalid={!!errors.sku} />
            {err("sku")}
          </div>
        </div>
      </Container>

      <div className="flex justify-end gap-x-2">
        <Button type="button" variant="secondary" onClick={() => navigate("/products")}>Cancel</Button>
        <Button type="submit" isLoading={create.isPending}>Create draft</Button>
      </div>
    </form>
  )
}

export const config = defineRouteConfig({ label: "Add for a seller", nested: "/products" })

export default NewSellerProductPage
