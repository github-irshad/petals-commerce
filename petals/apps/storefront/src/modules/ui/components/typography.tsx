import { clx } from "./clx"
import { HTMLAttributes } from "react"

/** Caps micro-label above headings: NEW IN, MIKE'S PICK. Write it in sentence case. */
export function CapsLabel({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={clx("text-label uppercase text-ink-muted", className)} {...props} />
}

/** Mike's sign-off. Only on the pick area, thank-you card and Meet Mike story. */
export function Signature({ className, children = "Mike" }: { className?: string; children?: string }) {
  return (
    <span className={clx("font-script text-signature text-cognac", className)}>— {children}</span>
  )
}
