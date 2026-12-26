import localFont from "next/font/local"
import { Cormorant_Garamond, Inter } from "next/font/google"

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
  display: "swap",
  variable: "--font-display",
})

// Only Inter's ₹ sign (1 KB, SIL Open Font License). Google keeps ₹ in Inter's 84 KB
// extended file, which every page with a price would otherwise download (#67).
// No fallback font may be added here: it would come before Inter.
const fontRupee = localFont({
  src: "../styles/fonts/rupee.woff2",
  weight: "400 600",
  display: "swap",
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+20B9" }],
  variable: "--font-rupee",
})

// Mike's signature only (placeholder until the real signature SVG exists): Caveat with just
// the letters of "— Mike" (SIL Open Font License). Other words need a new file.
const fontScript = localFont({
  src: "../styles/fonts/signature.woff2",
  weight: "700",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--font-script",
})

export const fontVariables = `${fontSans.variable} ${fontDisplay.variable} ${fontRupee.variable} ${fontScript.variable}`
