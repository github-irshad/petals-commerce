import { Metadata } from "next"
import { notFound } from "next/navigation"
import { retrieveCustomer } from "@lib/data/customer"
import { getMessagePrefs } from "@lib/data/account-profile"
import { getDevices } from "@lib/data/account-devices"
import Devices from "@modules/account/components/devices"
import ProfileView from "@modules/account/components/profile-view"
import YourData from "@modules/account/components/your-data"

export const metadata: Metadata = {
  title: "Profile",
  description: "Your details, mobile number and message preferences.",
}

const str = (v: unknown) => (typeof v === "string" ? v : "")

export default async function Profile() {
  const [customer, messagePrefs, devices] = await Promise.all([retrieveCustomer(), getMessagePrefs(), getDevices()])
  if (!customer) notFound()

  const meta = (customer.metadata ?? {}) as Record<string, unknown>
  const sizes = (meta.sizes && typeof meta.sizes === "object" ? meta.sizes : {}) as Record<string, unknown>

  return (
    <ProfileView
      data={{
        fullName: [customer.first_name, customer.last_name].filter(Boolean).join(" "),
        phone: customer.phone ?? null,
        // An address waiting for its code first (#34), else the confirmed one.
        email: str(meta.email_unconfirmed) || customer.email || "",
        confirmedEmail: customer.email ?? null,
        birthday: str(meta.birthday),
        sizes: { top: str(sizes.top), bottom: str(sizes.bottom), shoe: str(sizes.shoe) },
        // Kept server-side with consent times (#92); null when they couldn't be loaded.
        prefs: messagePrefs,
      }}
    >
      <Devices devices={devices} />
      <YourData phone={customer.phone ?? null} />
    </ProfileView>
  )
}
