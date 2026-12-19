import { Metadata } from "next"
import { notFound } from "next/navigation"
import { retrieveCustomer } from "@lib/data/customer"
import AddressesView, { type SavedAddress } from "@modules/account/components/addresses-view"

export const metadata: Metadata = {
  title: "Addresses",
  description: "Your saved delivery addresses.",
}

export default async function Addresses() {
  const customer = await retrieveCustomer()
  if (!customer) notFound()
  const addresses = (customer.addresses ?? []).map((a) => ({
    id: a.id,
    address_name: a.address_name ?? null,
    first_name: a.first_name ?? null,
    last_name: a.last_name ?? null,
    phone: a.phone ?? null,
    address_1: a.address_1 ?? null,
    address_2: a.address_2 ?? null,
    city: a.city ?? null,
    province: a.province ?? null,
    postal_code: a.postal_code ?? null,
    is_default_shipping: !!a.is_default_shipping,
  })) satisfies SavedAddress[]
  return <AddressesView addresses={addresses} />
}
