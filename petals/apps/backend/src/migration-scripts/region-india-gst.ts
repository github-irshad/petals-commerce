import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createProductTypesWorkflow,
  createRegionsWorkflow,
  createTaxRatesWorkflow,
  createTaxRegionsWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
import { GST_PRODUCT_TYPE_RATES, INDIA } from "../lib/india-tax"

/**
 * Sets up selling in India (board #24): INR as the store's default currency,
 * an "India" region with tax-inclusive prices, an India tax region using the
 * GST provider, and product-type rates for the GST slabs.
 *
 * Safe to run more than once: every step checks what already exists.
 */
export default async function regionIndiaGst({
  container,
}: {
  container: MedusaContainer
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const taxModule = container.resolve(Modules.TAX)

  // 1. Store: INR as the default, tax-inclusive currency.
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "supported_currencies.currency_code", "supported_currencies.is_default"],
  })
  const store = stores[0]
  if (!store) {
    logger.warn("India setup skipped: no store found yet.")
    return
  }
  const others = (store.supported_currencies ?? [])
    .filter((c) => c && c.currency_code !== INDIA.currencyCode)
    .map((c) => ({ currency_code: c!.currency_code, is_default: false }))
  await updateStoresWorkflow(container).run({
    input: {
      selector: { id: store.id },
      update: {
        supported_currencies: [
          { currency_code: INDIA.currencyCode, is_default: true, is_tax_inclusive: true },
          ...others,
        ],
      },
    },
  })

  // 2. Region: India, INR, prices include GST.
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id"],
    filters: { name: INDIA.regionName },
  })
  if (!regions.length) {
    await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: INDIA.regionName,
            currency_code: INDIA.currencyCode,
            countries: [INDIA.countryCode],
            automatic_taxes: true,
            is_tax_inclusive: true,
            payment_providers: ["pp_system_default"],
          },
        ],
      },
    })
    logger.info("Created region India (INR, tax-inclusive).")
  }

  // 3. Tax region: India on the GST provider, 18% default.
  let taxRegion = (
    await taxModule.listTaxRegions({ country_code: INDIA.countryCode })
  ).find((r) => !r.parent_id && !r.province_code)
  if (!taxRegion) {
    const { result } = await createTaxRegionsWorkflow(container).run({
      input: [
        {
          country_code: INDIA.countryCode,
          provider_id: INDIA.taxProviderId,
          default_tax_rate: { ...INDIA.defaultRate },
        },
      ],
    })
    taxRegion = result[0]
    logger.info("Created tax region India on the GST provider.")
  }

  // 4. Product types and their GST rates.
  const typeNames = GST_PRODUCT_TYPE_RATES.map((r) => r.productType)
  const { data: existingTypes } = await query.graph({
    entity: "product_type",
    fields: ["id", "value"],
    filters: { value: typeNames },
  })
  const missingTypes = typeNames.filter(
    (name) => !existingTypes.some((t) => t.value === name)
  )
  let types: { id: string; value: string }[] = existingTypes
  if (missingTypes.length) {
    const { result } = await createProductTypesWorkflow(container).run({
      input: { product_types: missingTypes.map((value) => ({ value })) },
    })
    types = [...existingTypes, ...result]
  }

  const existingRates = await taxModule.listTaxRates({ tax_region_id: taxRegion.id })
  const ratesToCreate = GST_PRODUCT_TYPE_RATES.filter(
    (r) => !existingRates.some((existing) => existing.code === r.code)
  ).map((r) => ({
    tax_region_id: taxRegion.id,
    rate: r.rate,
    code: r.code,
    name: r.name,
    metadata: r.slab
      ? { slab_threshold: r.slab.threshold, slab_rate_at_or_below: r.slab.rateAtOrBelow }
      : undefined,
    rules: [
      {
        reference: "product_type",
        reference_id: types.find((t) => t.value === r.productType)!.id,
      },
    ],
  }))
  if (ratesToCreate.length) {
    await createTaxRatesWorkflow(container).run({ input: ratesToCreate })
    logger.info(`Created ${ratesToCreate.length} GST product-type rates.`)
  }
}
