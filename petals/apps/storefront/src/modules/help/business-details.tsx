import type { BrandConfig } from "@lib/data/brand-config"

/** Who runs the shop (E-Commerce Rules 2020, rule 4(2), EC-282), from brand settings. Only what is entered; nothing at all without a legal name or address. */
export function BusinessDetails({ brand }: { brand: BrandConfig | null }) {
  if (!brand?.legal_name && !brand?.head_office_address) return null
  const branches = brand.branch_addresses ?? []
  return (
    <section aria-labelledby="bd-h" className="flex flex-col gap-3.5">
      <h2 id="bd-h" className="m-0 font-display text-[30px] font-semibold leading-[1.1] sm:text-[38px]">
        Who runs this shop
      </h2>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2.5 text-body" data-testid="business-details">
        {brand.legal_name && <Row label="Legal name">{brand.legal_name}</Row>}
        {brand.head_office_address && <Row label="Head office">{brand.head_office_address}</Row>}
        {branches.length > 0 && (
          <Row label={branches.length === 1 ? "Branch" : "Branches"}>
            {branches.map((a) => (
              <span key={a} className="mb-1 block">
                {a}
              </span>
            ))}
          </Row>
        )}
        {brand.domain && <Row label="Website">{brand.domain}</Row>}
      </dl>
    </section>
  )
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <dt className="text-ink-muted">{label}</dt>
    <dd className="m-0 whitespace-pre-line break-words">{children}</dd>
  </>
)
