/**
 * What shoppers must be able to see about us (Consumer Protection (E-Commerce)
 * Rules 2020, rules 4(2) and 4(4), EC-282): legal name, head office and branch
 * addresses, website, and contacts for customer care and the grievance officer.
 * Kept free of server imports: the admin's brand pages use it too.
 */

/** `designation` and `phone` are missing on settings saved before EC-282. */
export type GrievanceOfficer = { name: string; email: string; address: string; designation?: string | null; phone?: string | null }

export type BrandLegalDetails = {
  legal_name?: string | null
  head_office_address?: string | null
  domain?: string | null
  support_email?: string | null
  support_phone?: string | null
  grievance_officer?: Partial<GrievanceOfficer> | null
}

/** The setup scripts' stand-ins (src/lib/sbm-channel.ts): example.com, 00000 numbers, "placeholder". */
function isPlaceholder(value: string) {
  return /placeholder/i.test(value) || /@example\.(com|org|net)$/i.test(value) || /^\+?(91)?0{6,}$/.test(value.replace(/[\s()-]/g, ""))
}

export type LegalGap = { label: string; problem: "missing" | "placeholder" }

/** The required details that are empty or still a stand-in, in the order of the admin form. Branches are optional: there may be none. */
export function legalGaps(b: BrandLegalDetails): LegalGap[] {
  const g = b.grievance_officer
  const required: [string, string | null | undefined][] = [
    ["Legal name", b.legal_name],
    ["Head office address", b.head_office_address],
    ["Website", b.domain],
    ["Customer care email", b.support_email],
    ["Customer care phone", b.support_phone],
    ["Grievance officer's name", g?.name],
    ["Grievance officer's designation", g?.designation],
    ["Grievance officer's email", g?.email],
    ["Grievance officer's phone", g?.phone],
    ["Grievance officer's address", g?.address],
  ]
  return required.flatMap(([label, value]): LegalGap[] => {
    const v = value?.trim()
    if (!v) return [{ label, problem: "missing" }]
    return isPlaceholder(v) ? [{ label, problem: "placeholder" }] : []
  })
}
