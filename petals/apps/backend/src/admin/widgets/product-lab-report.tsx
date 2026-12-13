import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Badge, Button, Container, Heading, Input, Label, Text, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

/**
 * Lab test report on each product page (board #85). Skin and hair care
 * can't be approved without one; for other categories it's optional.
 */
type Report = { lab_name: string; nabl_certificate_no: string; report_date: string; batch_no: string; file_size: number }
type State = { required: boolean; report: Report | null }

const FIELDS: { key: keyof Omit<Report, "file_size">; label: string; type?: string }[] = [
  { key: "lab_name", label: "Lab name" },
  { key: "nabl_certificate_no", label: "NABL certificate no." },
  { key: "report_date", label: "Report date", type: "date" },
  { key: "batch_no", label: "Batch no." },
]

const ProductLabReport = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const client = useQueryClient()
  const key = ["sbm-lab-report", product.id]
  const url = `/admin/v1/products/${product.id}/lab-report`
  const { data, isLoading, isError } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const res = await fetch(url, { credentials: "include" })
      if (!res.ok) throw new Error()
      return (await res.json()) as State
    },
  })
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState<Record<string, string>>({})
  const [file, setFile] = useState<File | null>(null)
  useEffect(() => {
    const r = data?.report
    setF(r ? { lab_name: r.lab_name, nabl_certificate_no: r.nabl_certificate_no, report_date: r.report_date, batch_no: r.batch_no } : {})
  }, [data])

  const save = useMutation({
    mutationFn: async () => {
      const fd = new FormData()
      for (const { key: k } of FIELDS) fd.append(k, (f[k] ?? "").trim())
      if (file) fd.append("file", file)
      const res = await fetch(url, { method: "POST", credentials: "include", body: fd })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = String(body?.message ?? "")
        throw new Error(/^Invalid request/i.test(msg) ? "Check the details: the date can't be in the future and the certificate number looks like TC-5678." : msg || "Something went wrong.")
      }
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: key })
      client.invalidateQueries({ queryKey: ["sbm-listing", product.id] })
      toast.success("Lab report saved.")
      setEditing(false)
      setFile(null)
    },
    onError: (e) => toast.error((e as Error).message),
  })

  if (isLoading || isError || !data) {
    return (
      <Container className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">{isError ? "Couldn't load the lab report. Refresh to try again." : "Loading lab report…"}</Text>
      </Container>
    )
  }
  // Optional and empty: keep the page quiet.
  if (!data.required && !data.report && !editing) {
    return (
      <Container className="flex items-center justify-between px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">No lab report (not needed for this category).</Text>
        <Button size="small" variant="transparent" onClick={() => setEditing(true)}>Add</Button>
      </Container>
    )
  }

  return (
    <Container className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Heading level="h2">Lab report</Heading>
        {data.report ? (
          <Button size="small" variant="transparent" onClick={() => setEditing(!editing)}>{editing ? "Cancel" : "Edit"}</Button>
        ) : (
          <Badge color="red">Required</Badge>
        )}
      </div>
      {data.report && !editing ? (
        <>
          {FIELDS.map(({ key: k, label }) => (
            <div key={k} className="flex justify-between gap-x-4">
              <Text size="small" className="text-ui-fg-subtle">{label}</Text>
              <Text size="small">{data.report![k]}</Text>
            </div>
          ))}
          <a className="text-ui-fg-interactive txt-small" href={`${url}/file`} target="_blank" rel="noopener noreferrer">
            View full report (PDF, {Math.max(1, Math.round(data.report.file_size / 1024))} KB)
          </a>
        </>
      ) : (
        <>
          {!data.report && <Text size="small" className="text-ui-fg-subtle">Skin and hair care need a lab test report before approval.</Text>}
          {FIELDS.map(({ key: k, label, type }) => (
            <div key={k} className="flex flex-col gap-y-1">
              <Label htmlFor={`lab-${k}`}>{label}</Label>
              <Input id={`lab-${k}`} type={type ?? "text"} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            </div>
          ))}
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="lab-file">{data.report ? "Replace PDF (optional)" : "Report PDF"}</Label>
            <input id="lab-file" type="file" accept="application/pdf" className="txt-small" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="flex justify-end">
            <Button size="small" isLoading={save.isPending} disabled={!data.report && !file} onClick={() => save.mutate()}>
              Save lab report
            </Button>
          </div>
        </>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.side" })

export default ProductLabReport
