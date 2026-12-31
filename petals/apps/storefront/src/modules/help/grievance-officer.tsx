import type { BrandConfig } from "@lib/data/brand-config"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

/**
 * The grievance officer band (design canvas "Help", Consumer Protection
 * (E-Commerce) Rules 2020): name, designation, email, phone and address from brand settings,
 * the 48-hour / one-month promise, and the National Consumer Helpline.
 */
export function GrievanceOfficer({ brand, showFormLink = true, headingLevel = 2 }: { brand: BrandConfig | null; showFormLink?: boolean; headingLevel?: 1 | 2 }) {
  const g = brand?.grievance_officer
  const H = headingLevel === 1 ? "h1" : "h2"
  return (
    <div className="flex flex-col gap-3">
      <section aria-labelledby="gr-h" className="flex flex-col gap-6 bg-band px-5 py-7 text-band-ink sm:flex-row sm:px-12 sm:py-10">
        <div className="flex flex-1 flex-col gap-2.5">
          <p className="m-0 text-label uppercase text-band-muted">Grievance officer</p>
          <H id="gr-h" className="m-0 font-display text-[30px] font-semibold leading-[1.1] sm:text-[38px]">
            Not happy with how we handled it?
          </H>
          <p className="m-0 text-body text-band-muted">
            Write to our grievance officer. We acknowledge every complaint within 48 hours and resolve it within one month, as required by the Consumer Protection (E-Commerce) Rules, 2020.
          </p>
          {showFormLink && (
            <LocalizedClientLink
              href="/help/grievance"
              className="mt-2 inline-flex min-h-12 items-center self-start border border-band-ink bg-band-ink px-6 text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-band focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-band-ink"
            >
              Write to the grievance officer
            </LocalizedClientLink>
          )}
        </div>
        {g ? (
          <dl className="m-0 grid flex-1 grid-cols-[auto_1fr] content-start gap-x-5 gap-y-2.5 text-[14px] leading-[22px]">
            <dt className="text-band-muted">Name</dt>
            <dd className="m-0">{g.name}</dd>
            {g.designation && (
              <>
                <dt className="text-band-muted">Designation</dt>
                <dd className="m-0">{g.designation}</dd>
              </>
            )}
            <dt className="text-band-muted">Email</dt>
            <dd className="m-0 break-all">
              <a href={`mailto:${g.email}`} className="text-band-ink underline underline-offset-2">
                {g.email}
              </a>
            </dd>
            {g.phone && (
              <>
                <dt className="text-band-muted">Phone</dt>
                <dd className="m-0">
                  <a href={`tel:${g.phone.replace(/[^\d+]/g, "")}`} className="text-band-ink underline underline-offset-2">
                    {g.phone}
                  </a>
                </dd>
              </>
            )}
            <dt className="text-band-muted">Address</dt>
            <dd className="m-0">{g.address}</dd>
          </dl>
        ) : (
          <p className="m-0 flex-1 text-body text-band-muted">Use the form to reach the grievance officer.</p>
        )}
      </section>
      <p className="m-0 text-[12px] leading-[18px] text-ink-muted">
        Still unresolved after that? You can also contact the National Consumer Helpline: 1915 or{" "}
        <a href="https://consumerhelpline.gov.in" rel="noopener noreferrer" target="_blank" className="underline underline-offset-2">
          consumerhelpline.gov.in
        </a>
        .
      </p>
    </div>
  )
}
