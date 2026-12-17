import { Metadata } from "next"
import { notFound } from "next/navigation"
import { retrieveCustomer } from "@lib/data/customer"
import ProfileView from "@modules/account/components/profile-view"
import YourData from "@modules/account/components/your-data"

export const metadata: Metadata = {
  title: "Profile",
  description: "Your details, mobile number and message preferences.",
}

const str = (v: unknown) => (typeof v === "string" ? v : "")

export default async function Profile() {
  const customer = await retrieveCustomer()
  if (!customer) notFound()

  const meta = (customer.metadata ?? {}) as Record<string, unknown>
  const sizes = (meta.sizes && typeof meta.sizes === "object" ? meta.sizes : {}) as Record<string, unknown>
  const prefs = (meta.message_prefs && typeof meta.message_prefs === "object" ? meta.message_prefs : {}) as Record<string, unknown>

  return (
    <ProfileView
      data={{
        fullName: [customer.first_name, customer.last_name].filter(Boolean).join(" "),
        phone: customer.phone ?? null,
        // Confirmed email when there is one (#34), else the one given at sign-up.
        email: customer.email ?? str(meta.email_unconfirmed),
        birthday: str(meta.birthday),
        sizes: { top: str(sizes.top), bottom: str(sizes.bottom), shoe: str(sizes.shoe) },
        prefs: { picks: prefs.picks === true, offers: prefs.offers === true },
      }}
    >
      <YourData phone={customer.phone ?? null} />
    </ProfileView>
  )
}
