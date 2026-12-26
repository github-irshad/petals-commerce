import { Metadata } from "next"
import { NotFoundState } from "@modules/ui"

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false },
}

export default function NotFound() {
  return <NotFoundState />
}
