import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Checkbox, Container, Heading, Label, Text, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

/**
 * Who a bag, shoe or accessory suits (EC-345): Women, Men or both. The shop's
 * menus and filters use it. Only for categories with the "Suitable for" field.
 */
const FIELD = "suitable_for"
type Details = {
  attribute_set: { attributes: { code: string; options: string[] | null }[] } | null
  attributes: { code: string; value: unknown }[]
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json" } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong.")
  return body as T
}

const ProductSuitableFor = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const client = useQueryClient()
  const key = ["sbm-suitable-for", product.id]
  const url = `/admin/v1/products/${product.id}/attributes`
  const { data, isError } = useQuery({ queryKey: key, queryFn: () => call<Details>(url) })
  const [chosen, setChosen] = useState<string[]>([])
  const options = data?.attribute_set?.attributes.find((a) => a.code === FIELD)?.options ?? []
  const saved = ((data?.attributes.find((a) => a.code === FIELD)?.value as string[] | undefined) ?? []).join()
  useEffect(() => setChosen(saved ? saved.split(",") : []), [saved])

  const save = useMutation({
    mutationFn: async () => {
      // Saving replaces every detail of the product, so send the newest ones along.
      const now = await call<Details>(url)
      const values = Object.fromEntries(now.attributes.map((a) => [a.code, a.value]))
      return call<Details>(url, { method: "POST", body: JSON.stringify({ values: { ...values, [FIELD]: chosen } }) })
    },
    onSuccess: (r) => {
      client.setQueryData(key, r)
      toast.success(`Suitable for ${chosen.join(" and ")}. The shop follows in a minute or two.`)
    },
    onError: (e) => toast.error((e as Error).message),
  })

  if (isError) {
    return (
      <Container className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">Couldn't load who this product is suitable for. Refresh to try again.</Text>
      </Container>
    )
  }
  if (!options.length) return null
  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <Heading level="h2">Suitable for</Heading>
      <Text size="small" className="text-ui-fg-subtle">Shoppers find it under Women, Men or both.</Text>
      <div className="flex gap-x-6">
        {options.map((o) => (
          <div key={o} className="flex items-center gap-x-2">
            <Checkbox
              id={`suits-${o}`}
              checked={chosen.includes(o)}
              onCheckedChange={(on) => setChosen(options.filter((x) => (x === o ? on === true : chosen.includes(x))))}
            />
            <Label htmlFor={`suits-${o}`}>{o}</Label>
          </div>
        ))}
      </div>
      {!chosen.length && <Text size="small" className="text-ui-fg-error">Choose at least one.</Text>}
      <div className="flex justify-end">
        <Button size="small" variant="secondary" disabled={!chosen.length || chosen.join() === saved} isLoading={save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.side" })

export default ProductSuitableFor
