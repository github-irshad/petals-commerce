import { HttpTypes } from "@medusajs/types"

export type StorePolicies = {
  returnWindowDays: number
  freeReturns: boolean
  shippingRate: number
  handlingDays: { min: number; max: number }
  transitDays: { min: number; max: number }
}

const toNumber = (value: unknown) => {
  const number =
    typeof value === "string" && value.trim() === "" ? NaN : Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

/**
 * Reads the store policy keys set on a region's metadata in Medusa Admin.
 * Returns null when any value is missing or invalid, so callers omit policy
 * data instead of publishing guesses.
 */
export const getRegionPolicies = (
  region: Pick<HttpTypes.StoreRegion, "metadata"> | null | undefined
): StorePolicies | null => {
  const metadata = region?.metadata ?? {}
  const values = {
    returnWindowDays: toNumber(metadata.return_window_days),
    shippingRate: toNumber(metadata.shipping_rate),
    handlingMin: toNumber(metadata.handling_days_min),
    handlingMax: toNumber(metadata.handling_days_max),
    transitMin: toNumber(metadata.transit_days_min),
    transitMax: toNumber(metadata.transit_days_max),
  }
  if (Object.values(values).some((value) => value === null)) {
    return null
  }

  return {
    returnWindowDays: values.returnWindowDays!,
    freeReturns:
      metadata.free_returns === true || metadata.free_returns === "true",
    shippingRate: values.shippingRate!,
    handlingDays: { min: values.handlingMin!, max: values.handlingMax! },
    transitDays: { min: values.transitMin!, max: values.transitMax! },
  }
}

/**
 * Days a shopper can return a product, 0 when it can't be returned, null when
 * we don't know. From the brand's own window and the product's own rule, as on
 * the product page; the region values above are Medusa's and only fill the
 * policy pages.
 */
export const returnDays = (returnable: boolean | undefined, windowDays: number | null | undefined): number | null => {
  if (returnable === false) return 0
  return returnable === undefined || windowDays == null ? null : windowDays
}

/** schema.org return policy; undefined when unknown, so nothing is guessed. */
export const buildReturnPolicy = (days: number | null, countryCode: string) => {
  if (days === null) return undefined
  const base = { "@type": "MerchantReturnPolicy", applicableCountry: countryCode.toUpperCase() }
  return days > 0
    ? { ...base, returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", merchantReturnDays: days }
    : { ...base, returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted" }
}

export const formatDayRange = ({ min, max }: { min: number; max: number }) =>
  min === max ? `${min}` : `${min}-${max}`
