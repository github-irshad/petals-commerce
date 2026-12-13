"use client"

import { useEffect, useState } from "react"
import { Note } from "./form-bits"

/** A note left by the add-product form when a draft was saved with something still to fix. */
export function SavedNote() {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    const t = sessionStorage.getItem("sbm-add-product-note")
    if (t) {
      sessionStorage.removeItem("sbm-add-product-note")
      setText(t)
    }
  }, [])
  return text ? <Note tone="alert">{text}</Note> : null
}
