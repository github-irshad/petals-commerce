/** "Arrives by Tue, 30 Dec", "Arrives 24–29 Dec" or "Arrives 30 Dec – 2 Jan" (dates are IST calendar days, ISO yyyy-mm-dd). Safe on server and client. */

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })

/** The backend sends this date when a seller can't sell and there is no day back (paused, suspended or closed; #129). */
export const noDateBack = (backOn: string) => backOn.startsWith("9999")

/** "This seller is away…" with the first day back, or a plain line when there is none. */
export const awayText = (backOn: string) => (noDateBack(backOn) ? "This seller isn't taking orders right now." : `This seller is away. You can order again from ${day(backOn)}.`)

export function arrivalText(from: string, to: string) {
  if (from === to) return `Arrives by ${weekday(to)}`
  const [fy, fm] = from.split("-")
  const [ty, tm] = to.split("-")
  // Same month: "Arrives 24–29 Dec"; else "Arrives 30 Dec – 2 Jan".
  if (fy === ty && fm === tm) return `Arrives ${Number(from.slice(8))}–${day(to)}`
  return `Arrives ${day(from)} – ${day(to)}`
}
