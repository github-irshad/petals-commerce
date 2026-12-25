import { Button, Container, Heading, Input, Label, Table, Text, toast } from "@medusajs/ui"
import { FormEvent, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { useBrandConfig, useUpdateBrandConfig, type PlatformHoliday } from "../../../../../lib/brand-configs"

const show = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

/** Settings → Brands → one brand → Holidays (board #116): days with no dispatch deadlines for any seller. */
const HolidaysPage = () => {
  const { id = "" } = useParams()
  const { data, isLoading, isError, error } = useBrandConfig(id)
  const save = useUpdateBrandConfig(id)
  const [date, setDate] = useState("")
  const [name, setName] = useState("")
  const [errors, setErrors] = useState<{ date?: string; name?: string }>({})

  if (isLoading) return <Container><Text className="text-ui-fg-subtle">Loading holidays…</Text></Container>
  if (isError || !data) return <Container><Text className="text-ui-fg-error">{(error as Error)?.message ?? "Couldn't load this brand."}</Text></Container>

  const holidays = data.brand_config.dispatch_rules?.holidays ?? []
  const store = (next: PlatformHoliday[], done: string, after?: () => void) =>
    save.mutate(
      { dispatch_rules: { holidays: [...next].sort((a, b) => a.date.localeCompare(b.date)) } },
      {
        onSuccess: () => {
          toast.success(done)
          after?.()
        },
        onError: (err) => toast.error((err as Error).message),
      }
    )

  const add = (e: FormEvent) => {
    e.preventDefault()
    const errs: { date?: string; name?: string } = {}
    if (!date) errs.date = "Choose a date."
    else if (holidays.some((h) => h.date === date)) errs.date = "This date is already in the list."
    if (!name.trim()) errs.name = "Name the holiday."
    else if (/[<>]/.test(name)) errs.name = "Use plain text."
    setErrors(errs)
    if (Object.keys(errs).length) return
    store([...holidays, { date, name: name.trim() }], "Holiday added. New orders count around it.", () => {
      setDate("")
      setName("")
    })
  }

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="flex flex-col gap-y-1 px-6 py-4">
        <Link to={`/settings/brands/${id}`} className="text-ui-fg-subtle text-small">
          ← {data.brand_config.name}
        </Link>
        <Heading level="h1">Holidays</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          No dispatch deadlines run and couriers don&apos;t move on these days, for every seller. Sellers see them in their settings and can add their own. Orders already placed keep their dates.
        </Text>
      </Container>

      <Container className="px-0 py-0">
        {holidays.length === 0 ? (
          <Text className="text-ui-fg-subtle px-6 py-4">No holidays yet. Add the days most couriers are closed.</Text>
        ) : (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Date</Table.HeaderCell>
                <Table.HeaderCell>Name</Table.HeaderCell>
                <Table.HeaderCell />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {holidays.map((h) => (
                <Table.Row key={h.date}>
                  <Table.Cell>{show(h.date)}</Table.Cell>
                  <Table.Cell>{h.name}</Table.Cell>
                  <Table.Cell className="text-right">
                    <Button size="small" variant="transparent" disabled={save.isPending} aria-label={`Remove ${h.name}`} onClick={() => store(holidays.filter((x) => x.date !== h.date), "Holiday removed.")}>
                      Remove
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Container>

      <Container className="px-6 py-4">
        <form onSubmit={add} noValidate className="flex flex-wrap items-start gap-4">
          <div className="flex flex-col gap-y-1">
            <Label htmlFor="date" size="small" weight="plus">Date</Label>
            <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} aria-describedby={errors.date ? "date-error" : undefined} />
            {errors.date && <Text id="date-error" size="small" className="text-ui-fg-error">{errors.date}</Text>}
          </div>
          <div className="flex min-w-[240px] flex-1 flex-col gap-y-1">
            <Label htmlFor="name" size="small" weight="plus">Name</Label>
            <Input id="name" maxLength={60} placeholder="e.g. Republic Day" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name} aria-describedby={errors.name ? "name-error" : undefined} />
            {errors.name && <Text id="name-error" size="small" className="text-ui-fg-error">{errors.name}</Text>}
          </div>
          <Button type="submit" className="mt-6" isLoading={save.isPending}>
            Add holiday
          </Button>
        </form>
      </Container>
    </div>
  )
}

export default HolidaysPage
