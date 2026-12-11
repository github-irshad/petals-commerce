import { Caveat, Cormorant_Garamond, Inter } from "next/font/google"

// Self-hosted by next/font at build time; only the weights the design
// system uses (frontend-guidelines §2.2).
export const fontSans = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-sans",
})

export const fontDisplay = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["500", "600"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-display",
})

// Mike's signature only (placeholder until the real signature SVG exists),
// so it is not preloaded on every page.
export const fontScript = Caveat({
  subsets: ["latin"],
  weight: ["700"],
  display: "swap",
  preload: false,
  variable: "--font-script",
})

export const fontVariables = `${fontSans.variable} ${fontDisplay.variable} ${fontScript.variable}`
