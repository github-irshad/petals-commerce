import { HttpTypes } from "@medusajs/types"
import { isVariantInStock } from "./inventory"
import { convertToLocale } from "./money"
import { getPricedVariants } from "./product-structured-data"

export const renderProductMarkdown = ({
  product,
  region,
  origin,
  countryCode,
  brandName,
  sellerName,
  returnWithin,
}: {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  origin: string
  countryCode: string
  brandName: string | null
  sellerName: string | null
  returnWithin: number | null
}) => {
  const base = `${origin}/${countryCode}`
  const productUrl = `${base}/products/${product.handle}`
  const currency = region.currency_code
  const optionTitles = new Map(
    (product.options ?? []).map((option) => [option.id, option.title])
  )

  const facts = [
    brandName && `- Brand: ${brandName}`,
    sellerName && `- Sold by: ${sellerName}`,
    returnWithin !== null && `- Returns: ${returnWithin > 0 ? `within ${returnWithin} days of delivery` : "not returnable"}`,
    "- Delivery: the charge depends on the pincode and is shown in the bag",
  ].filter(Boolean)

  const variants = getPricedVariants(product)
  const variantRows = variants.map((variant) => {
    const options = (variant.options ?? [])
      .map((value) => `${optionTitles.get(value.option_id ?? "") ?? "Option"}: ${value.value}`)
      .join(", ")
    const price = convertToLocale({
      amount: variant.calculated_price!.calculated_amount!,
      currency_code: currency,
    })
    const stock = isVariantInStock(variant) ? "In stock" : "Out of stock"
    return `| ${options || variant.title} | ${variant.sku ?? ""} | ${price} | ${stock} | \`${variant.id}\` |`
  })

  return `# ${product.title}

${product.description ?? ""}

- URL: ${productUrl}
- Availability: ${variants.some(isVariantInStock) ? "In stock" : "Out of stock"}
${facts.join("\n")}

## Variants

| Options | SKU | Price | Availability | Variant ID |
| --- | --- | --- | --- | --- |
${variantRows.join("\n")}

## Buy

- Add to cart: POST \`variant_id={variant_id}&quantity={n}\` (form-encoded) to ${base}/cart/add
- Checkout link: ${origin}/buy/{variant_id}:{quantity}?context/address_country=${countryCode.toUpperCase()}

## Policies

- [Shipping information](${base}/shipping)
- [Return policy](${base}/returns)
- [Terms of service](${base}/terms)
- [Privacy policy](${base}/privacy)
- [Contact](${base}/contact)
`
}
