import { notFound, redirect } from "next/navigation"
import { BankForm } from "@modules/seller/components/bank-form"
import { BusinessForm } from "@modules/seller/components/business-form"
import { DocumentsStep } from "@modules/seller/components/documents-step"
import { PickupForm } from "@modules/seller/components/pickup-form"
import { SellerGate } from "@modules/seller/components/seller-gate"
import { StepHeader } from "@modules/seller/components/step-header"
import { STEPS } from "@lib/seller/rules"
import { getOnboarding } from "@lib/seller/session"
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
  if (!Form) notFound()
  const number = STEPS.findIndex((s) => s.key === step) + 1

  const result = await getOnboarding()
  // Under review or approved: details are locked, show the status page.
  if (result.state === "ok" && !result.onboarding.editable) redirect(`/${countryCode}/seller/onboarding`)
  // The email must be confirmed before any step (#201).
  if (result.state === "ok" && result.onboarding.email_verified === false) redirect(`/${countryCode}/seller/onboarding/verify-email`)

  return (
    <SellerGate countryCode={countryCode} result={result}>
      {(o: Onboarding) => (
        <div className="mx-auto flex max-w-[760px] flex-col gap-6">
          <StepHeader step={number} />
          <Form onboarding={o} />
        </div>
      )}
    </SellerGate>
  )
}
