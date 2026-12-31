import type { SellerDetails } from "@lib/data/shop"
import { BUSINESS_TYPES } from "@lib/seller/rules"

/** Who the seller is, as the E-Commerce Rules ask (#281): the same list on product pages, orders and in Seller Centre. Only what the seller has. */
export function SellerDetailsList({ name, details: d }: { name: string; details: SellerDetails }) {
  const type = BUSINESS_TYPES.find(([k]) => k === d.business_type)?.[1]
  const rows: [string, string][] = [
    ["Shop name", name],
    ["Business name", d.legal_name ?? ""],
    ["Business type", type ?? ""],
    ["Registration", d.gstin ? "Registered under GST" : d.msme_number ? "Registered as MSME" : ""],
    ["GSTIN", d.gstin ?? ""],
    ["MSME (Udyam) number", d.msme_number ?? ""],
    ["Address", d.address ?? ""],
    ["Customer care", d.contact ? `+91 ${d.contact.phone.replace(/^\+?91(?=\d{10}$)/, "")}` : ""],
    ["Email", d.contact?.email ?? ""],
    ["Complaints", d.contact?.name ?? ""],
    // Plain text, not a link: the seller types it and we don't check where it goes.
    ["Website", d.website?.replace(/^https?:\/\//, "") ?? ""],
  ]
  return (
    <dl className="m-0 grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-x-4 gap-y-1.5 text-body-s">
      {rows
        .filter(([, v]) => v)
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="m-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  )
}
