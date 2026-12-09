/**
 * Starting GST setup for India. These values are only the seed: after setup,
 * rates live in the Tax Module and are edited in admin (Settings → Tax
 * Regions → India), never in code.
 *
 * Slabs follow the GST Council's rates from 22 Sept 2025: apparel and
 * footwear are 5% up to ₹2,500 per piece/pair (value before tax) and 18%
 * above. To be confirmed with the CA (board #126).
 */
export const INDIA = {
  regionName: "India",
  countryCode: "in",
  currencyCode: "inr",
  taxProviderId: "tp_gst_india",
  defaultRate: { rate: 18, code: "GST", name: "GST 18%" },
} as const

export type GstProductTypeRate = {
  productType: string
  code: string
  name: string
  rate: number
  slab?: { threshold: number; rateAtOrBelow: number }
}

export const GST_PRODUCT_TYPE_RATES: GstProductTypeRate[] = [
  {
    productType: "Apparel",
    code: "GST-APPAREL",
    name: "Apparel: 5% up to ₹2,500, else 18%",
    rate: 18,
    slab: { threshold: 2500, rateAtOrBelow: 5 },
  },
  {
    productType: "Footwear",
    code: "GST-FOOTWEAR",
    name: "Footwear: 5% up to ₹2,500, else 18%",
    rate: 18,
    slab: { threshold: 2500, rateAtOrBelow: 5 },
  },
  {
    productType: "Fabrics",
    code: "GST-FABRICS",
    name: "Fabrics 5%",
    rate: 5,
  },
]
