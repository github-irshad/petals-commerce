import { SVGProps } from "react"

/**
 * Thin stroke icons (1.5px, 24px box, square caps), drawn in currentColor.
 * Kept in-house so the kit has no icon dependency (frontend-guidelines §4).
 */
const paths = {
  alert: "M12 8v5M12 16.5v.5M3 20 12 4l9 16H3Z",
  check: "m5 12.5 4.5 4.5L19 7.5",
  "wifi-off": "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M13.8 10.2A10 10 0 0 1 19 13M2 9.5a15 15 0 0 1 4.3-2.9M10 5.1A15 15 0 0 1 22 9.5M12 20v.01",
  search: "M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM16 16l5 5",
  lock: "M6 11h12v10H6V11ZM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 3",
  bag: "M5 8h14l-1 13H6L5 8ZM9 8V6a3 3 0 0 1 6 0v2",
  heart: "M12 20s-7.5-4.4-7.5-10A4.5 4.5 0 0 1 12 7.3 4.5 4.5 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10Z",
  flask: "M9.5 3h5M10 3v6l-5 9.5A1.7 1.7 0 0 0 6.5 21h11a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c1-3.5 4-5.5 7.5-5.5s6.5 2 7.5 5.5",
  menu: "M4 7h16M4 12h16M4 17h16",
  "chevron-down": "m6 9.5 6 6 6-6",
  close: "M6 6l12 12M18 6 6 18",
} as const

export type IconName = keyof typeof paths

export function Icon({
  name,
  size = 24,
  ...props
}: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d={paths[name]} />
    </svg>
  )
}
