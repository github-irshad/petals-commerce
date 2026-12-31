"use client"

import { FormEvent, useRef, useState } from "react"
import { Button, Field, Icon } from "@modules/ui"
import { clx } from "@modules/ui/components/clx"
import { saveDocumentProfile } from "@lib/seller/actions"
import { SELLING_CATEGORIES } from "@lib/seller/rules"
import type { Onboarding } from "@lib/seller/types"
import { Chips, FormFeedback, Note, StepActions, useSellerForm } from "./form-bits"
import { FormCard } from "./step-header"

const HELP: Record<string, string> = {
  gst_certificate: "GSTIN must match the business details you entered.",
  pan_card: "Used for tax deduction at payout.",
  cancelled_cheque: "Name and account must match the bank account in step 3.",
  brand_authorisation: "Proof you can sell this brand: a letter from the brand, a distributor invoice, or a trademark certificate.",
  cosmetic_licence: "Issued under the Drugs and Cosmetics rules. We check the licence number on each product label.",
}
const STATUS: Record<string, { text: string; tone: string }> = {
  missing: { text: "Not uploaded", tone: "text-ink-muted" },
  uploaded: { text: "Uploaded", tone: "text-success" },
  accepted: { text: "Accepted", tone: "text-success" },
  rejected: { text: "Needs a new upload", tone: "text-error" },
}
const MAX_BYTES = 10 * 1024 * 1024

export function DocumentsStep({ onboarding: initial }: { onboarding: Onboarding }) {
  const f = useSellerForm()
  const [onboarding, setOnboarding] = useState(initial)
  const d = onboarding.documents
  const profileSaved = !!d.grievance_contact && Array.isArray(d.selling_categories)
  const [editingProfile, setEditingProfile] = useState(!profileSaved)
  const [p, setP] = useState({
    selling_categories: d.selling_categories ?? [],
    sells_other_brands: d.sells_other_brands,
    name: d.grievance_contact?.name ?? "",
    phone: d.grievance_contact?.phone ?? "",
    email: d.grievance_contact?.email ?? "",
  })
  const [uploading, setUploading] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<Record<string, string>>({})
  const inputs = useRef<Record<string, HTMLInputElement | null>>({})

  const saveProfile = () =>
    f.run(
      () =>
        saveDocumentProfile({
          selling_categories: p.selling_categories,
          sells_other_brands: p.sells_other_brands,
          grievance_contact: { name: p.name, phone: p.phone, email: p.email },
        }),
      (r) => {
        if (r.onboarding) setOnboarding(r.onboarding)
        setEditingProfile(false)
      }
    )

  const upload = async (type: string, file: File | undefined) => {
    if (!file) return
    setUploadError(({ [type]: _x, ...rest }) => rest)
    if (file.size > MAX_BYTES) {
      setUploadError((e) => ({ ...e, [type]: "Files can be up to 10 MB. Try a smaller scan or photo." }))
      return
    }
    setUploading(type)
    try {
      const body = new FormData()
      body.set("type", type)
      body.set("file", file)
      const res = await fetch("/api/seller/documents", { method: "POST", body })
      const json = await res.json().catch(() => ({ ok: false, message: "Something went wrong on our side. Please try again." }))
      if (json.sessionExpired) return f.go("/login?expired=1")
      if (!json.ok) setUploadError((e) => ({ ...e, [type]: json.message }))
      else setOnboarding(json.onboarding)
    } catch {
      setUploadError((e) => ({ ...e, [type]: "We couldn't upload that. Check your connection and try again." }))
    } finally {
      setUploading(null)
      if (inputs.current[type]) inputs.current[type]!.value = ""
    }
  }

  const missing = d.required.filter((r) => r.status === "missing" || r.status === "rejected")
  const submit = (later: boolean) => (e?: FormEvent) => {
    e?.preventDefault()
    if (editingProfile) return saveProfile()
    if (!later && missing.length) {
      f.setErrors(Object.fromEntries(missing.map((m) => [`doc-${m.type}`, `Upload your ${m.label.toLowerCase()}.`])))
      return
    }
    f.go("/onboarding")
  }

  return (
    <form onSubmit={submit(false)} noValidate className="flex flex-col gap-6">
      <FormFeedback errors={f.errors} message={f.message} />

      <FormCard intro="What you sell decides which documents we need. The grievance contact is shown to shoppers on your product pages and with their orders.">
        {editingProfile ? (
          <>
            <Chips id="selling_categories" legend="What do you sell?" multiple options={SELLING_CATEGORIES} value={p.selling_categories} onChange={(v) => setP({ ...p, selling_categories: v })} error={f.errors.selling_categories} />
            <Chips
              id="sells_other_brands"
              legend="Do you sell brands other than your own?"
              options={[["yes", "Yes"], ["no", "No, only my own brand"]]}
              value={p.sells_other_brands === null ? [] : [p.sells_other_brands ? "yes" : "no"]}
              onChange={([x]) => setP({ ...p, sells_other_brands: x === "yes" })}
              error={f.errors.sells_other_brands}
            />
            <div className="flex flex-col gap-3 border-t border-line pt-5">
              <p className="text-label uppercase text-ink-muted">Grievance contact</p>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
                <Field id="grievance_name" label="Name" className="sm:col-span-2" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} error={f.errors.grievance_name} />
                <Field id="grievance_phone" label="Phone" prefix="+91" inputMode="tel" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} error={f.errors.grievance_phone} />
                <Field id="grievance_email" label="Email" type="email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} error={f.errors.grievance_email} />
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <Note tone="ok">
              <strong className="font-semibold">Saved.</strong>{" "}
              {(d.selling_categories ?? []).map((c) => SELLING_CATEGORIES.find(([k]) => k === c)?.[1] ?? c).join(", ")} ·{" "}
              {d.sells_other_brands ? "sells other brands" : "own brand only"} · complaints to {d.grievance_contact?.name}
            </Note>
            {onboarding.editable && (
              <Button variant="link" className="self-start" onClick={() => setEditingProfile(true)}>
                Change these answers
              </Button>
            )}
          </div>
        )}
      </FormCard>

      {!editingProfile && (
        <FormCard intro="Upload a clear scan or photo of each document.">
          <ul className="flex flex-col">
            {d.required.map((doc) => {
              const st = STATUS[doc.status] ?? STATUS.missing
              const done = doc.status === "uploaded" || doc.status === "accepted"
              const err = uploadError[doc.type] ?? f.errors[`doc-${doc.type}`]
              return (
                <li key={doc.type} id={`doc-${doc.type}`} className="flex items-start gap-3.5 border-b border-line py-4 first:pt-0">
                  <span
                    aria-hidden="true"
                    className={clx(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border",
                      done ? "border-ink bg-ink text-surface-100" : "border-line-strong bg-surface-0"
                    )}
                  >
                    {done && <Icon name="check" size={14} />}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="text-body-s font-semibold">
                      {doc.label} <span className="font-normal text-ink-muted">(required)</span>
                    </p>
                    <p className="text-body-s text-ink-muted">{HELP[doc.type]}</p>
                    <p className={clx("text-body-s", st.tone)}>{uploading === doc.type ? "Uploading…" : st.text}</p>
                    {doc.status === "rejected" && doc.review_note && <p className="text-body-s text-error">Our team: {doc.review_note}</p>}
                    {err && (
                      <p role="alert" className="flex items-start gap-1 text-body-s text-error">
                        <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                        <span>{err}</span>
                      </p>
                    )}
                  </div>
                  {onboarding.editable && (
                    <label
                      className={clx(
                        "relative inline-flex min-h-11 shrink-0 cursor-pointer items-center border border-ink px-3.5 text-button uppercase focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink",
                        uploading && "pointer-events-none opacity-60"
                      )}
                    >
                      {done ? "Replace" : "Upload"}
                      <input
                        ref={(el) => {
                          inputs.current[doc.type] = el
                        }}
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        aria-label={`${done ? "Replace" : "Upload"} ${doc.label}`}
                        className="absolute inset-0 cursor-pointer opacity-0"
                        disabled={!!uploading}
                        onChange={(e) => upload(doc.type, e.target.files?.[0])}
                      />
                    </label>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="flex items-start gap-2 text-body-s text-ink-muted">
            <Icon name="lock" size={16} className="mt-0.5 shrink-0" />
            PDF or photo (JPG, PNG or WebP), up to 10 MB each. Documents are stored encrypted and seen only by our onboarding team.
          </p>
        </FormCard>
      )}

      <StepActions
        back={() => f.go("/onboarding/bank")}
        pending={f.pending || !!uploading}
        onSaveLater={editingProfile ? undefined : submit(true)}
        continueLabel={editingProfile ? "Save and show documents" : "Continue"}
      />
    </form>
  )
}
