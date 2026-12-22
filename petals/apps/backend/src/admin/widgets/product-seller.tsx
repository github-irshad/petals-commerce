import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Label, Switch, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { SellerSelect } from "../components/seller-select"
import { useProductSeller, useSetProductSeller, useSetSellerCod } from "../lib/sellers"

/** Who sells this product, with a way to move it to another seller (board #192). */
const ProductSeller = ({ data }: DetailWidgetProps<AdminProduct>) => {
  const { data: seller, isLoading, isError } = useProductSeller(data.id)
  const move = useSetProductSeller(data.id)
  const cod = useSetSellerCod(data.id)
  const [editing, setEditing] = useState(false)
  const [choice, setChoice] = useState("")

  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Seller</Heading>
        {!editing && (
          <Button size="small" variant="transparent" onClick={() => setEditing(true)}>
            Change
          </Button>
        )}
      </div>
      {isLoading ? (
        <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
      ) : isError ? (
        <Text size="small" className="text-ui-fg-error">Couldn't load the seller.</Text>
      ) : (
        <Text size="small">{seller?.seller ? seller.seller.display_name : "No seller. Choose one so this product can be sold."}</Text>
      )}
      {seller?.seller && (
        <div className="flex items-start gap-x-2 border-t pt-3">
          <Switch
            id="seller-cod"
            checked={seller.seller.cod_allowed !== false}
            disabled={cod.isPending}
            onCheckedChange={(v) =>
              cod.mutate(
                { sellerId: seller.seller!.id, cod_allowed: v },
                { onSuccess: () => toast.success(v ? "Cash on delivery is on for this seller." : "Cash on delivery is off for this seller."), onError: (e) => toast.error((e as Error).message) }
              )
            }
          />
          <div>
            <Label htmlFor="seller-cod" size="small" weight="plus">
              Cash on delivery for this seller
            </Label>
            <Text size="small" className="text-ui-fg-subtle">
              Applies to all their products. To turn it off for this product only, add metadata cod_allowed = false.
            </Text>
          </div>
        </div>
      )}
      {editing && (
        <div className="flex flex-col gap-y-2">
          <SellerSelect id="product-seller" value={choice} onChange={setChoice} />
          <div className="flex gap-2">
            <Button
              size="small"
              disabled={!choice}
              isLoading={move.isPending}
              onClick={() =>
                move.mutate(choice, {
                  onSuccess: (r) => {
                    toast.success(`Moved to ${r.seller.display_name}.`)
                    setEditing(false)
                  },
                  onError: (e) => toast.error((e as Error).message),
                })
              }
            >
              Save
            </Button>
            <Button size="small" variant="secondary" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ id: "sbm-product-seller", zone: "product.details.side" })

export default ProductSeller
