/** Our server's own coupon message (#266: limit or minimum bag), which is written for shoppers; null for any other error. */
export function couponMessage(error: unknown): string | null {
  const text = error instanceof Error ? error.message : ""
  return /((?:Coupon [A-Za-z0-9_-]+ (?:needs a bag of|is above the discount)|Together these coupons are)[^<>]{1,160}\.)$/.exec(text)?.[1] ?? null
}
