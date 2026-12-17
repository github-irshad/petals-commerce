import { Metadata } from "next"
import { SuccessState } from "@modules/ui/components/states"

export const metadata: Metadata = {
  title: "Account deleted",
  robots: { index: false },
}

/** Shown after a shopper deletes their account (board #39). Nothing personal on it. */
export default function AccountDeletedPage() {
  return (
    <div className="content-container py-16">
      <SuccessState
        headingLevel={1}
        label="Account deleted"
        title="Your account has been deleted."
        primary={{ label: "Continue shopping", href: "/" }}
      >
        You&apos;ve been signed out. Your profile, addresses, saved bag and sign-ups are erased. Orders are kept for tax
        law with invoice details only, no longer linked to you. You can sign up again with the same number any time.
      </SuccessState>
    </div>
  )
}
