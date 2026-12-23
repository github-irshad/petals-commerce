import { defineRouteConfig } from "@medusajs/admin-sdk"
import { QuestionMarkCircle } from "@medusajs/icons"
import { Badge, Button, Checkbox, Container, Drawer, Heading, Input, Label, Select, StatusBadge, Switch, Table, Tabs, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { SELLER_PAGES, SHOPPER_PAGES, useDeleteHelp, useHelpEntries, useHelpInsights, useSaveHelp, type HelpEntry } from "../../lib/help"

type Audience = "seller" | "shopper"
type Draft = { id?: string; kind: "tip" | "faq"; audience: Audience; locale: "en" | "ml"; key: string; pages: string[]; title: string; body: string; rank: string; is_published: boolean }

const PAGES: Record<Audience, [string, string][]> = { seller: SELLER_PAGES, shopper: SHOPPER_PAGES }
const WHO: Record<Audience, string> = { seller: "sellers", shopper: "shoppers" }
const blank = (kind: "tip" | "faq", audience: Audience): Draft => ({ kind, audience, locale: "en", key: "", pages: [], title: "", body: "", rank: "100", is_published: true })
const toDraft = (e: HelpEntry): Draft => ({
  id: e.id,
  kind: e.kind,
  audience: e.audience,
  locale: e.locale,
  key: e.key ?? "",
  pages: e.pages ?? [],
  title: e.title,
  body: e.body,
  rank: String(e.rank),
  is_published: e.is_published,
})

function Editor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [d, setD] = useState(draft)
  const save = useSaveHelp()
  const del = useDeleteHelp()
  const isNew = !d.id
  const submit = () => {
    const rank = Number(d.rank)
    if (!d.title.trim() || !d.body.trim()) return toast.error("Fill in the title and the text.")
    if (d.kind === "faq" && !d.pages.length) return toast.error("Choose at least one page.")
    if (!Number.isInteger(rank) || rank < 0) return toast.error("Order must be a whole number.")
    const body = isNew
      ? { kind: d.kind, audience: d.audience, locale: d.locale, ...(d.kind === "tip" ? { key: d.key.trim() } : { pages: d.pages }), title: d.title.trim(), body: d.body.trim(), rank, is_published: d.is_published }
      : { id: d.id, ...(d.kind === "faq" ? { pages: d.pages } : {}), title: d.title.trim(), body: d.body.trim(), rank, is_published: d.is_published }
    save.mutate(body, {
      onSuccess: () => {
        toast.success(`Saved. ${d.audience === "seller" ? "Sellers" : "Shoppers"} see it on their next page load.`)
        onClose()
      },
      onError: (e) => toast.error((e as Error).message),
    })
  }
  return (
    <Drawer.Content>
      <Drawer.Header>
        <Drawer.Title>{isNew ? (d.kind === "tip" ? "New tip" : "New question") : d.kind === "tip" ? `Tip: ${d.key}` : "Question"}</Drawer.Title>
      </Drawer.Header>
      <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
        {isNew && (
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">Language</Label>
            <Select value={d.locale} onValueChange={(v) => setD({ ...d, locale: v as "en" | "ml" })}>
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="en">English</Select.Item>
                <Select.Item value="ml">Malayalam</Select.Item>
              </Select.Content>
            </Select>
          </div>
        )}
        {d.kind === "tip" && isNew && (
          <div className="flex flex-col gap-y-2">
            <Label htmlFor="help-key" size="small" weight="plus">Key</Label>
            <Input id="help-key" value={d.key} placeholder="e.g. hsn" onChange={(e) => setD({ ...d, key: e.target.value })} />
            <Text size="xsmall" className="text-ui-fg-subtle">The page asks for the tip by this key. A Malayalam tip uses the same key as the English one.</Text>
          </div>
        )}
        {d.kind === "faq" && (
          <fieldset className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">Show on</Label>
            <div className="grid grid-cols-2 gap-2">
              {PAGES[d.audience].map(([k, label]) => (
                <label key={k} className="flex items-center gap-x-2 text-ui-fg-base">
                  <Checkbox
                    checked={d.pages.includes(k)}
                    onCheckedChange={(on) => setD({ ...d, pages: on ? [...d.pages, k] : d.pages.filter((p) => p !== k) })}
                  />
                  <Text size="small">{label}</Text>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="help-title" size="small" weight="plus">{d.kind === "tip" ? "Title" : "Question"}</Label>
          <Input id="help-title" maxLength={160} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
        </div>
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="help-body" size="small" weight="plus">{d.kind === "tip" ? "Text" : "Answer"}</Label>
          <Textarea id="help-body" rows={7} maxLength={2000} value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} />
          <Text size="xsmall" className="text-ui-fg-subtle">Plain text, up to 2000 characters. No &lt; or &gt;.</Text>
        </div>
        <div className="flex flex-col gap-y-2">
          <Label htmlFor="help-rank" size="small" weight="plus">Order</Label>
          <Input id="help-rank" type="number" min={0} value={d.rank} onChange={(e) => setD({ ...d, rank: e.target.value })} />
          <Text size="xsmall" className="text-ui-fg-subtle">Lower numbers show first.</Text>
        </div>
        <div className="flex items-center gap-x-2">
          <Switch id="help-pub" checked={d.is_published} onCheckedChange={(v) => setD({ ...d, is_published: v })} />
          <Label htmlFor="help-pub" size="small" weight="plus">Shown to {WHO[d.audience]}</Label>
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        {!isNew && (
          <Button
            variant="danger"
            isLoading={del.isPending}
            onClick={() => {
              if (!window.confirm(`Delete this help text? ${d.audience === "seller" ? "Sellers" : "Shoppers"} won't see it any more.`)) return
              del.mutate(d.id!, { onSuccess: () => (toast.success("Deleted."), onClose()), onError: (e) => toast.error((e as Error).message) })
            }}
          >
            Delete
          </Button>
        )}
        <Drawer.Close asChild>
          <Button variant="secondary">Cancel</Button>
        </Drawer.Close>
        <Button isLoading={save.isPending} onClick={submit}>
          Save
        </Button>
      </Drawer.Footer>
    </Drawer.Content>
  )
}

/**
 * /app/help: help texts, editable without a deploy. Seller Centre: "?" tips
 * and page FAQs (board #112). Shop: help centre questions by topic (#184).
 */
const HelpPage = () => {
  const [audience, setAudience] = useState<Audience>("seller")
  const [tab, setTab] = useState("tip")
  const [editing, setEditing] = useState<Draft | null>(null)
  const { data, isLoading, isError, error } = useHelpEntries()
  const insights = useHelpInsights()
  const rows = (data?.help_entries ?? []).filter((e) => e.kind === tab && e.audience === audience)
  const pageLabel = (k: string) => PAGES[audience].find(([p]) => p === k)?.[1] ?? k
  const opened = (insights.data?.most_opened ?? []).filter((o) => (o as { audience?: string }).audience === audience)
  const missed = (insights.data?.failed_searches ?? []).filter((m) => (m as { audience?: string }).audience === audience)

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <Heading level="h1">Help texts</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {audience === "seller"
              ? <>The &ldquo;?&rdquo; tips and the questions shown in Seller Centre. Changes show on the seller&apos;s next page load.</>
              : <>The questions in the shop&apos;s help centre (/help), by topic. Changes show within a few minutes.</>}
          </Text>
        </div>
        {tab !== "insights" && (
          <Button size="small" variant="secondary" onClick={() => setEditing(blank(tab as "tip" | "faq", audience))}>
            {tab === "tip" ? "Add tip" : "Add question"}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-4 px-6 py-4">
        <Tabs value={audience} onValueChange={(v) => (setAudience(v as Audience), setTab(v === "shopper" ? "faq" : "tip"))}>
          <Tabs.List>
            <Tabs.Trigger value="seller">Seller Centre</Tabs.Trigger>
            <Tabs.Trigger value="shopper">Shop help centre</Tabs.Trigger>
          </Tabs.List>
        </Tabs>
        <Tabs value={tab} onValueChange={setTab}>
          <Tabs.List>
            {audience === "seller" && <Tabs.Trigger value="tip">Tips</Tabs.Trigger>}
            <Tabs.Trigger value="faq">Questions</Tabs.Trigger>
            <Tabs.Trigger value="insights">What {WHO[audience]} look for</Tabs.Trigger>
          </Tabs.List>
        </Tabs>
      </div>
      {tab === "insights" ? (
        insights.isLoading ? (
          <Text className="px-6 py-8 text-ui-fg-subtle">Loading…</Text>
        ) : insights.isError ? (
          <Text className="px-6 py-8 text-ui-fg-error">{(insights.error as Error).message}</Text>
        ) : (
          <div className="grid gap-6 px-6 py-4 md:grid-cols-2">
            <div className="flex flex-col gap-y-2">
              <Heading level="h2">Most opened questions</Heading>
              {opened.length ? (
                opened.map((o) => (
                  <div key={o.id} className="flex justify-between gap-4">
                    <Text size="small">{o.title}</Text>
                    <Text size="small" className="tabular-nums text-ui-fg-subtle">{o.opened_count}</Text>
                  </div>
                ))
              ) : (
                <Text size="small" className="text-ui-fg-subtle">No questions opened yet.</Text>
              )}
            </div>
            <div className="flex flex-col gap-y-2">
              <Heading level="h2">Searches with no answer</Heading>
              <Text size="xsmall" className="text-ui-fg-subtle">Add a question for the common ones.</Text>
              {missed.length ? (
                missed.map((m) => (
                  <div key={m.query} className="flex justify-between gap-4">
                    <Text size="small">&ldquo;{m.query}&rdquo;</Text>
                    <Text size="small" className="tabular-nums text-ui-fg-subtle">{m.count}</Text>
                  </div>
                ))
              ) : (
                <Text size="small" className="text-ui-fg-subtle">Every search found an answer so far.</Text>
              )}
            </div>
          </div>
        )
      ) : isLoading ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Loading help texts…</Text>
      ) : isError ? (
        <Text className="px-6 py-8 text-ui-fg-error">{(error as Error).message}</Text>
      ) : rows.length === 0 ? (
        <Text className="px-6 py-8 text-ui-fg-subtle">Nothing here yet. Add the first one.</Text>
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>{tab === "tip" ? "Key" : "Pages"}</Table.HeaderCell>
              <Table.HeaderCell>{tab === "tip" ? "Title" : "Question"}</Table.HeaderCell>
              <Table.HeaderCell>Language</Table.HeaderCell>
              {tab === "faq" && <Table.HeaderCell>Opened</Table.HeaderCell>}
              <Table.HeaderCell>Status</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((e) => (
              <Table.Row key={e.id} className="cursor-pointer" onClick={() => setEditing(toDraft(e))}>
                <Table.Cell>{tab === "tip" ? <code>{e.key}</code> : (e.pages ?? []).map(pageLabel).join(", ")}</Table.Cell>
                <Table.Cell className="max-w-[420px] truncate">{e.title}</Table.Cell>
                <Table.Cell>
                  <Badge size="2xsmall">{e.locale === "ml" ? "Malayalam" : "English"}</Badge>
                </Table.Cell>
                {tab === "faq" && <Table.Cell className="tabular-nums">{e.opened_count}</Table.Cell>}
                <Table.Cell>
                  <StatusBadge color={e.is_published ? "green" : "grey"}>{e.is_published ? "Shown" : "Hidden"}</StatusBadge>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}
      <Drawer open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && <Editor key={editing.id ?? `new-${editing.kind}`} draft={editing} onClose={() => setEditing(null)} />}
      </Drawer>
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Help texts", icon: QuestionMarkCircle })

export default HelpPage
