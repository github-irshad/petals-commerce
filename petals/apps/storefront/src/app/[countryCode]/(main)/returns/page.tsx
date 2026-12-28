import { metadataFor } from "@lib/util/seo"
import { getRefundTerms, type RefundCase } from "@lib/data/brand-config"
import { getStorePolicies } from "@lib/data/store-policies"
import { PoliciesUnavailable, PolicyPage } from "@modules/policies/templates"

export const dynamic = "force-static"
export const revalidate = 60

export const generateMetadata = metadataFor({
  title: "Return policy",
  description: "Which products can be returned, for how long, and how refunds are paid.",
  path: "/returns",
})

const CASES: { id: RefundCase; title: string }[] = [
  { id: "return_seller_fault", title: "It arrived damaged, wrong or not as expected" },
  { id: "return_fit", title: "The size or fit isn't right" },
  { id: "return_changed_mind", title: "You changed your mind" },
  { id: "refused_prepaid", title: "You refuse a parcel you paid for online" },
  { id: "refused_cod", title: "You refuse a cash on delivery parcel" },
  { id: "not_reached_prepaid", title: "The courier couldn't reach you, or the address was wrong" },
  { id: "courier_failed", title: "The courier lost, damaged or couldn't deliver it" },
]

export default async function ReturnsPage(props: {
  params: Promise<{ countryCode: string }>
}) {
  const { countryCode } = await props.params
  const [{ current }, terms] = await Promise.all([getStorePolicies(countryCode), getRefundTerms()])

  return (
    <PolicyPage title="Return policy">
      {current ? (
        <>
          <p>
            You can return items within {current.returnWindowDays} days of
            delivery. Items are returned by mail.
          </p>
          {terms && (
            <>
              <h2>What you get back</h2>
              <dl className="flex flex-col gap-3">
                {CASES.filter((c) => terms[c.id]).map((c) => (
                  <div key={c.id}>
                    <dt className="font-semibold">{c.title}</dt>
                    <dd className="m-0">{terms[c.id]}</dd>
                  </div>
                ))}
              </dl>
              <p>
                Orders keep the terms in force on the day they were placed. The
                return page of your order shows yours. You can cancel before
                the package ships and get everything back.
              </p>
            </>
          )}
        </>
      ) : (
        <PoliciesUnavailable />
      )}
    </PolicyPage>
  )
}
