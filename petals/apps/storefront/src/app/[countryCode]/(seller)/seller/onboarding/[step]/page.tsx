import { notFound, redirect } from "next/navigation"
import { BankForm } from "@modules/seller/components/bank-form"
import { BusinessForm } from "@modules/seller/components/business-form"
import { AgreementStep } from "@modules/seller/components/agreement-step"
import { DocumentsStep } from "@modules/seller/components/documents-step"
import { PickupForm } from "@modules/seller/components/pickup-form"
import { SellerGate } from "@modules/seller/components/seller-gate"
import { StepHeader } from "@modules/seller/components/step-header"
import { STEPS } from "@lib/seller/rules"
import { getAgreement, getOnboarding } from "@lib/seller/session"
import type { Onboarding } from "@lib/seller/types"

const FORMS = {
  business: BusinessForm,
  "pickup-address": PickupForm,
  bank: BankForm,
  documents: DocumentsStep,
} as const

export async function generateMetadata({ params }: { params: Promise<{ step: string }> }) {
  const { step } = await params
  const s = STEPS.find((x) => x.key === step)
  return { title: `${s?.label ?? "Application"} · Seller Centre` }
}

export default async function OnboardingStep({ params }: { params: Promise<{ countryCode: string; step: string }> }) {
  const { countryCode, step } = await params
  const Form = FORMS[step as keyof typeof FORMS]
  if (!Form && step !== "agreement") notFound()
  const number = STEPS.findIndex((s) => s.key === step) + 1

  const result = await getOnboarding()
  const o = result.state === "ok" ? result.onboarding : null
  // A trading seller only comes back here to accept a new agreement version.
  const resignOnly = step === "agreement" && !!o && !o.editable && o.agreement.needs_acceptance
  // Under review or approved: details are locked, show the status page.
  if (o && !o.editable && !resignOnly) redirect(`/${countryCode}/seller/onboarding`)
  // The email must be confirmed before any step (#201).
  if (result.state === "ok" && result.onboarding.email_verified === false) redirect(`/${countryCode}/seller/onboarding/verify-email`)

  const agreement = step === "agreement" && result.state === "ok" ? await getAgreement() : null

  return (
    <SellerGate countryCode={countryCode} result={result}>
      {(o: Onboarding) => (
        <div className="mx-auto flex max-w-[760px] flex-col gap-6">
          <StepHeader step={number} />
          {step === "agreement" ? (
            agreement?.agreement ? (
              <AgreementStep view={agreement} resubmit={resignOnly} />
            ) : (
              <p className="text-body text-ink-muted">The seller agreement isn&apos;t available right now. Please try again in a few minutes.</p>
            )
          ) : (
            Form && <Form onboarding={o} />
          )}
        </div>
      )}
    </SellerGate>
  )
}
