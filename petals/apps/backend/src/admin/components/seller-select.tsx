import { Input, Label, Select, Text } from "@medusajs/ui"
import { useState } from "react"
import { useSellers } from "../lib/sellers"

/** Search and pick a seller. Suspended sellers are listed but can't be picked. */
export const SellerSelect = ({
  value,
  onChange,
  error,
  id = "seller",
}: {
  value: string
  onChange: (id: string) => void
  error?: string
  id?: string
}) => {
  const [q, setQ] = useState("")
  const { data, isLoading, isError } = useSellers(q.trim())
  const sellers = data?.sellers ?? []
  return (
    <div className="flex flex-col gap-y-2">
      <Label htmlFor={id} size="small" weight="plus">
        Seller
      </Label>
      <Input placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search sellers" />
      <Select value={value} onValueChange={onChange}>
        <Select.Trigger id={id} aria-invalid={!!error}>
          <Select.Value placeholder={isLoading ? "Loading sellers…" : "Choose a seller"} />
        </Select.Trigger>
        <Select.Content>
          {sellers.map((s) => (
            <Select.Item key={s.id} value={s.id} disabled={["suspended", "closed"].includes(s.status)}>
              {s.display_name} {s.status !== "approved" ? `(${s.status.replace("_", " ")})` : ""}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      {isError && <Text size="small" className="text-ui-fg-error">Couldn't load sellers.</Text>}
      {!isLoading && !isError && sellers.length === 0 && (
        <Text size="small" className="text-ui-fg-subtle">{q ? `No seller matches "${q}".` : "No sellers yet."}</Text>
      )}
      {error && <Text size="small" className="text-ui-fg-error">{error}</Text>}
    </div>
  )
}
