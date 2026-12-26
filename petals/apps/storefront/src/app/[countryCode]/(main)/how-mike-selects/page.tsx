import { metadataFor } from "@lib/util/seo"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, Signature } from "@modules/ui"

export const generateMetadata = metadataFor({
  title: "How Mike selects",
  description: "Every seller is verified and every product is hand-picked by Mike before it goes live. Skin and hair care is lab tested.",
  path: "/how-mike-selects",
})

const STEPS: { title: string; text: string }[] = [
  {
    title: "The seller is verified first",
    text: "Before anyone can list, we check their GST registration, PAN and bank account, and speak to them. Only verified sellers can sell here.",
  },
  {
    title: "Every product is hand-picked by Mike",
    text: "Sellers send each product for review. Mike looks at what it is, what it's made of, the photos and the price, and turns most of them down. A product goes live only when he says yes.",
  },
  {
    title: "Skin and hair care is lab tested",
    text: "Each skin and hair care product needs a test report from a NABL-accredited lab. You can read the report on the product page and match the batch number on your pack.",
  },
  {
    title: "Fresh stock only",
    text: "For skin and hair care we track stock by batch. The batch that expires first ships first, and batches with less than six months left are held back.",
  },
  {
    title: "Brands keep their own names",
    text: "We curate; we never rebrand. What you see on the page is the maker's own brand, with the label details the law asks for.",
  },
  {
    title: "Prices and returns are clear",
    text: "Prices include all taxes and never go above the MRP. Each product says whether it can be returned and for how long.",
  },
]

/** "How Mike selects" (board #94): the curation promise, linked from the homepage. */
export default function HowMikeSelectsPage() {
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-10 px-4 py-12 sm:px-8 lg:py-16">
      <div className="flex flex-col gap-4">
        <p className="text-label uppercase text-ink-muted">How Mike selects</p>
        <h1 className="font-display text-display-l-phone sm:text-display-l">Hand-picked by Mike. Sold by verified sellers.</h1>
        <p className="text-body-l text-ink-muted">
          Most of what&apos;s sold online is filler. Here, nothing goes live until a person has checked the seller and the product. This is what that
          means.
        </p>
      </div>
      <ol className="flex flex-col divide-y divide-line border-y border-line">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-5 py-6">
            <span className="font-display text-heading-s tabular-nums text-ink-muted">{String(i + 1).padStart(2, "0")}</span>
            <div className="flex flex-col gap-1.5">
              <h2 className="text-[16px] font-semibold leading-6">{s.title}</h2>
              <p className="text-body text-ink-muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-4">
        <p className="text-body-l">If I wouldn&apos;t buy it for myself or my family, it isn&apos;t here.</p>
        <Signature />
      </div>
      <LocalizedClientLink href="/store" className={`${buttonClasses("primary")} self-start`}>
        Shop Mike&apos;s picks
      </LocalizedClientLink>
    </div>
  )
}
