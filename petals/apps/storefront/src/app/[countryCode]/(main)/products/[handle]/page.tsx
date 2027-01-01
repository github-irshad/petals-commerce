import { Metadata } from "next"
import { notFound } from "next/navigation"
import { listProducts } from "@lib/data/products"
import { getRegion, listRegions } from "@lib/data/regions"
import ProductView from "@modules/product-page"
import { getProductAttributes, getProductExtras } from "@lib/data/shop"
import { getBrandConfig, getRefundTerms } from "@lib/data/brand-config"
import { HttpTypes } from "@medusajs/types"
import { isVariantInStock } from "@lib/util/inventory"
import {
  buildBreadcrumbs,
  buildProductStructuredData,
  getPricedVariants,
  toJsonLd,
} from "@lib/util/product-structured-data"
import { metaDescription, pageMetadata } from "@lib/util/seo"
import { getSiteOrigin, listCountryCodes } from "@lib/util/site"
import { returnDays } from "@lib/util/store-policies"

type Props = {
  params: Promise<{ countryCode: string; handle: string }>
}

export const dynamic = "force-static"
export const revalidate = 60

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params
  const { handle } = params
  const region = await getRegion(params.countryCode)

  if (!region) {
    notFound()
  }

  const product = await listProducts({
    countryCode: params.countryCode,
    queryParams: { handle },
  }).then(({ response }) => response.products[0])

  if (!product) {
    notFound()
  }

  const [origin, regions, extras] = await Promise.all([getSiteOrigin(), listRegions(), getProductExtras(product.id)])
  const path = `/products/${product.handle}`
  const productUrl = `${origin}/${params.countryCode}${path}`
  // The maker's brand first, unless the title already says it
  const brandName = extras?.brand?.name
  const title = brandName && !product.title.toLowerCase().includes(brandName.toLowerCase()) ? `${brandName} ${product.title}` : product.title

  return {
    ...pageMetadata({
      title,
      description: metaDescription(product.description, `${title}, hand-picked by Mike and sold by a verified seller.`),
      countryCode: params.countryCode,
      path,
      image: product.thumbnail ? { url: product.thumbnail, alt: product.title } : null,
    }),
    alternates: {
      canonical: productUrl,
      languages: Object.fromEntries(
        listCountryCodes(regions).map((code) => [
          `en-${code.toUpperCase()}`,
          `${origin}/${code}${path}`,
        ])
      ),
      types: { "text/markdown": `${productUrl}.md` },
    },
  }
}

const ProductMetaTags = ({
  product,
  region,
}: {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
}) => {
  const variants = getPricedVariants(product)
  const cheapest = variants.reduce<HttpTypes.StoreProductVariant | undefined>(
    (min, v) =>
      !min ||
      v.calculated_price!.calculated_amount! <
        min.calculated_price!.calculated_amount!
        ? v
        : min,
    undefined
  )
  const currency = region.currency_code.toUpperCase()
  const amount = cheapest?.calculated_price?.calculated_amount?.toFixed(2)

  return (
    <>
      <meta property="og:type" content="product" />
      {amount && (
        <>
          <meta property="product:price:amount" content={amount} />
          <meta property="product:price:currency" content={currency} />
          <meta property="og:price:amount" content={amount} />
          <meta property="og:price:currency" content={currency} />
        </>
      )}
      <meta
        property="product:availability"
        content={variants.some(isVariantInStock) ? "in stock" : "out of stock"}
      />
    </>
  )
}

export default async function ProductPage(props: Props) {
  const params = await props.params
  const region = await getRegion(params.countryCode)

  if (!region) {
    notFound()
  }

  const pricedProduct = await listProducts({
    countryCode: params.countryCode,
    queryParams: { handle: params.handle, fields: "*variants.calculated_price,+variants.inventory_quantity,*variants.options,*variants.options.option,*options,*options.values,*images,*categories,+metadata" } as never,
  }).then(({ response }) => response.products[0])

  if (!pricedProduct) {
    notFound()
  }

  const [origin, extras, attributes, brand, refundTerms] = await Promise.all([
    getSiteOrigin(),
    getProductExtras(pricedProduct.id),
    getProductAttributes(pricedProduct.id),
    getBrandConfig(),
    getRefundTerms(),
  ])
  const structuredData = buildProductStructuredData({
    product: pricedProduct,
    region,
    countryCode: params.countryCode,
    productUrl: `${origin}/${params.countryCode}/products/${pricedProduct.handle}`,
    brandName: extras?.brand?.name ?? null,
    sellerName: extras?.seller?.name ?? null,
    returnWithin: returnDays(extras?.curation.returnable, brand?.return_window_days),
  })
  // The same trail as the page's own breadcrumb
  const category = pricedProduct.categories?.[0]
  const breadcrumbs = buildBreadcrumbs(origin, [
    { name: "Home", path: `/${params.countryCode}` },
    ...(category ? [{ name: category.name, path: `/${params.countryCode}/categories/${category.handle}` }] : []),
    { name: pricedProduct.title, path: `/${params.countryCode}/products/${pricedProduct.handle}` },
  ])

  return (
    <>
      <ProductMetaTags product={pricedProduct} region={region} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: toJsonLd([structuredData, breadcrumbs]) }}
      />
      <ProductView product={pricedProduct} extras={extras} attributes={attributes} returnWindowDays={brand?.return_window_days ?? null} refundTerms={refundTerms} codEnabled={!!brand?.cod_enabled} countryCode={params.countryCode} />
    </>
  )
}
