import { Text } from "@modules/common/components/ui"
import { VariantPrice } from "types/global"

/** Only the current price: Medusa's "original price" isn't the lowest of the last 30 days, so it can't be shown as the old price (#280). */
export default async function PreviewPrice({ price }: { price: VariantPrice }) {
  if (!price) {
    return null
  }

  return (
    <Text className="text-ui-fg-muted" data-testid="price">
      {price.calculated_price}
    </Text>
  )
}
