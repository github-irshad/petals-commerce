import { Button, Container, Heading, StatusBadge, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState, type ReactNode } from "react"
import { Link, useParams } from "react-router-dom"
import { documentUrl, sharedDetails, STATUS, useApplication, useDecide, useRecordCheck, when, type Application, type Requirement } from "../../../lib/seller-applications"

const CHECK_COLOR = { pending: "grey", verified: "green", rejected: "red" } as const
const CHECK_LABEL = { pending: "Not checked", verified: "Verified", rejected: "Problem" }
const HISTORY: Record<string, string> = { verified: "verified", rejected: "marked as a problem", approved: "approved", changes_requested: "sent back for changes" }
const CHECK_NAME: Record<string, string> = { identity_call: "Identity call", email: "Owner's email", gstin: "GSTIN", pan: "PAN", bank_account: "Bank account", document: "Document", decision: "Application" }
const words = (s: string | null) => (s ? s.replace(/[_-]/g, " ").replace(/^./, (c) => c.toUpperCase()) : "–")

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[180px_1fr] gap-3">
    <Text size="small" className="text-ui-fg-subtle">{label}</Text>
    <Text size="small" className="break-words">{children || "–"}</Text>
  </div>
)

/** What the team compares for one check. */
const Subject = ({ app, req }: { app: Application; req: Requirement }) => {
  const [show, setShow] = useState(false)
  if (req.type === "identity_call") return <Text size="small">Call {app.owner?.name ?? "the owner"} on {app.owner?.phone ?? "–"}</Text>
  if (req.type === "email") return <Text size="small">{app.owner?.email ?? "–"}</Text>
  if (req.type === "gstin") return <Text size="small">{app.seller.gstin ?? "–"} · {app.seller.legal_name ?? "–"}</Text>
  if (req.type === "pan") return <Text size="small">{app.seller.pan ?? "–"}</Text>
  if (req.type === "bank_account") {
    const b = app.bank_account
    return <Text size="small">{b ? `${b.account_holder} · ${b.account_number ?? "–"} · ${b.ifsc}` : "–"}</Text>
  }
  const doc = app.documents.find((d) => d.id === req.subject_id)
  if (!doc) return <Text size="small" className="text-ui-fg-subtle">Not uploaded yet</Text>
  const url = documentUrl(app.seller.id, doc.id)
  return (
    <div className="flex flex-col gap-y-2">
      <div className="flex items-center gap-3">
        <Text size="small" className="text-ui-fg-subtle">Uploaded {when(doc.uploaded_at)}</Text>
        {doc.mime_type.startsWith("image/") && <Button size="small" variant="transparent" onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</Button>}
        <a href={url} className="text-ui-fg-interactive txt-small underline">Download</a>
      </div>
      {show && <img src={url} alt={doc.label} className="max-h-[600px] max-w-full self-start rounded border" />}
    </div>
  )
}

const CheckRow = ({ app, req, open }: { app: Application; req: Requirement; open: boolean }) => {
  const record = useRecordCheck(app.seller.id)
  const [note, setNote] = useState<string | null>(null)
  const ready = req.type === "identity_call" || !!req.subject_id
  const send = (status: "verified" | "rejected") =>
    record.mutate(
      { type: req.type, status, ...(req.type === "document" ? { subject_id: req.subject_id! } : {}), ...(status === "rejected" ? { notes: note!.trim() } : {}) },
      { onSuccess: () => setNote(null), onError: (e) => toast.error((e as Error).message) }
    )
  return (
    <div className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-y-1">
          <div className="flex items-center gap-2">
            <Text size="small" weight="plus">{req.label}</Text>
            <StatusBadge color={CHECK_COLOR[req.status]}>{CHECK_LABEL[req.status]}</StatusBadge>
          </div>
          <Subject app={app} req={req} />
          {req.status === "rejected" && req.notes && <Text size="small" className="text-ui-fg-error">{req.notes}</Text>}
        </div>
        {open && ready && (
          <div className="flex shrink-0 gap-2">
            {req.status !== "verified" && <Button size="small" variant="secondary" isLoading={record.isPending} onClick={() => send("verified")}>Mark verified</Button>}
            {note === null && <Button size="small" variant="transparent" onClick={() => setNote("")}>Problem…</Button>}
          </div>
        )}
      </div>
      {open && note !== null && (
        <div className="flex flex-col gap-y-2">
          <Textarea aria-label={`What's wrong: ${req.label}`} placeholder="What's wrong? The seller sees this when you send the application back." value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          <div className="flex gap-2">
            <Button size="small" isLoading={record.isPending} disabled={!note.trim()} onClick={() => send("rejected")}>Save problem</Button>
            <Button size="small" variant="transparent" onClick={() => setNote(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  )
}

const Decision = ({ app }: { app: Application }) => {
  const decide = useDecide(app.seller.id)
  const prompt = usePrompt()
  const [note, setNote] = useState("")
  const act = async (action: "approve" | "request_changes" | "reject") => {
    if (action !== "request_changes") {
      const sure = await prompt(
        action === "approve"
          ? { title: `Approve ${app.seller.display_name}?`, description: "They can add products straight away, and get an email.", confirmText: "Approve", variant: "confirmation" }
          : { title: `Reject ${app.seller.display_name}?`, description: "The account closes, they can't sign in again, and your reason is emailed to them. This can't be undone here. To let them fix something, ask for changes instead.", confirmText: "Reject" }
      )
      if (!sure) return
    }
    decide.mutate(
      { action, ...(action !== "approve" && note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          setNote("")
          toast.success(action === "approve" ? "Approved." : action === "reject" ? "Rejected. The seller gets your reason." : "Sent back. The seller sees what to fix.")
        },
        onError: (e) => toast.error((e as Error).message),
      }
    )
  }
  const left = app.requirements.filter((r) => r.status !== "verified").length
  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <Heading level="h2">Decision</Heading>
      <Textarea aria-label="Note to the seller" placeholder="Note to the seller (needed to ask for changes or reject; they see it)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      {app.repeat_account.length > 0 && <Text size="small" className="text-ui-fg-subtle">Don't mention the match with an earlier account in the note.</Text>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="small" isLoading={decide.isPending} disabled={!app.can_approve} onClick={() => act("approve")}>Approve</Button>
        <Button size="small" variant="secondary" isLoading={decide.isPending} disabled={!note.trim()} onClick={() => act("request_changes")}>Ask for changes</Button>
        <Button size="small" variant="danger" isLoading={decide.isPending} disabled={!note.trim()} onClick={() => act("reject")}>Reject</Button>
        {left > 0 && <Text size="small" className="text-ui-fg-subtle">{left} {left === 1 ? "check" : "checks"} left before you can approve.</Text>}
      </div>
    </Container>
  )
}

/** /app/seller-applications/:id: one application, its checks and documents, and the decision (EC-260). */
const SellerApplicationPage = () => {
  const { id } = useParams()
  const { data: app, isLoading, isError, error } = useApplication(id!)
  if (isLoading) return <Container><Text className="text-ui-fg-subtle">Loading application…</Text></Container>
  if (isError || !app) return <Container><Text className="text-ui-fg-error">{(error as Error)?.message ?? "Application not found."}</Text></Container>
  const s = app.seller
  const status = STATUS[s.status] ?? { label: words(s.status), color: "grey" as const }
  const open = ["submitted", "in_review"].includes(s.status)
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="flex flex-col gap-y-3 px-6 py-4">
        <Link to="/seller-applications" className="text-ui-fg-interactive txt-small">← Seller applications</Link>
        <div className="flex items-center gap-3">
          <Heading level="h1">{s.display_name}</Heading>
          <StatusBadge color={status.color}>{status.label}</StatusBadge>
        </div>
        {app.repeat_account.map((m) => (
          <Text key={m.seller_id} size="small" className="text-ui-fg-error">Same {sharedDetails(m)} as {m.display_name}{m.legal_name ? ` (${m.legal_name})` : ""}{m.status === "suspended" ? ", a suspended seller" : ", an application we rejected"}. Look into it before approving.</Text>
        ))}
        {s.status === "needs_changes" && s.review_note && <Text size="small">Waiting for the seller to fix: “{s.review_note}”</Text>}
        <div className="flex flex-col gap-y-1">
          <Field label="Sent">{s.submitted_at ? when(s.submitted_at) : null}</Field>
          <Field label="Legal name">{s.legal_name}</Field>
          <Field label="Business type">{words(s.business_type)}</Field>
          <Field label="Place">{[s.city, s.state].filter(Boolean).join(", ")}</Field>
          <Field label="Owner">{app.owner && [app.owner.name, app.owner.email, app.owner.phone].filter(Boolean).join(" · ")}</Field>
          <Field label="Will sell">{s.selling_categories.map(words).join(", ")}</Field>
          <Field label="Sells other brands">{s.sells_other_brands === null ? null : s.sells_other_brands ? "Yes" : "No"}</Field>
          <Field label="Complaints contact">{s.grievance_contact && [s.grievance_contact.name, s.grievance_contact.email, s.grievance_contact.phone].filter(Boolean).join(" · ")}</Field>
          {app.addresses.map((a) => (
            <Field key={a.type} label={`${words(a.type)} address`}>{[a.contact_name, a.phone, a.address_1, a.address_2, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(", ")}</Field>
          ))}
          <Field label="Agreement">{app.agreements[0] && `Version ${app.agreements[0].version}, signed by ${app.agreements[0].signed_name} on ${when(app.agreements[0].signed_at)}`}</Field>
        </div>
      </Container>
      <Container className="divide-y p-0">
        <div className="flex flex-col gap-y-1 px-6 py-4">
          <Heading level="h2">Checks</Heading>
          <Text size="small" className="text-ui-fg-subtle">Compare the GSTIN and legal name with the GST portal, and the bank account with the cheque or statement.</Text>
        </div>
        {app.requirements.map((r) => <CheckRow key={`${r.type}:${r.subject_id ?? r.label}`} app={app} req={r} open={open} />)}
      </Container>
      {open && <Decision app={app} />}
      <Container className="flex flex-col gap-y-2 px-6 py-4">
        <Heading level="h2">History</Heading>
        {app.history.length === 0 ? <Text size="small" className="text-ui-fg-subtle">Nothing checked yet.</Text> : app.history.map((h) => {
          const doc = h.type === "document" ? app.documents.find((d) => d.id === h.subject_id)?.label : null
          return (
            <Text key={h.id} size="small">
              {when(h.checked_at)} · {doc ?? CHECK_NAME[h.type] ?? h.type} {h.type === "decision" && h.status === "rejected" ? "rejected" : HISTORY[h.status] ?? h.status} by {h.checked_by_name ?? "a team member"}{h.notes ? `: “${h.notes}”` : ""}
            </Text>
          )
        })}
      </Container>
      {app.contact_changes.length > 0 && (
        <Container className="flex flex-col gap-y-2 px-6 py-4">
          <Heading level="h2">Earlier contact details</Heading>
          <Text size="small" className="text-ui-fg-subtle">What shoppers saw until the seller changed it.</Text>
          {app.contact_changes.map((c) => (
            <Text key={c.id} size="small">Until {when(c.changed_at)}: {[c.before.contact?.name, c.before.contact?.email, c.before.contact?.phone, c.before.website, c.before.msme_number].filter(Boolean).join(" · ") || "nothing given"}</Text>
          ))}
        </Container>
      )}
    </div>
  )
}

export default SellerApplicationPage
