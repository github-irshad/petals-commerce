import { redirect } from "next/navigation"

/** The account hub opens on Orders (design: Account has no separate overview). */
export default async function AccountHome({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  redirect(`/${countryCode}/account/orders`)
}
