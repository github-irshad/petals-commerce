"use server"

import { redirect } from "next/navigation"
import { forwardedClient } from "@lib/forwarded-client"
import { endSession, getAuthHeaders } from "./cookies"
import { signout } from "./customer"

const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

/** Session expired (board #161/#166): clear the stale session, then show sign-in. */
export async function signInAgain(countryCode: string) {
  await endSession()
  redirect(`/${encodeURIComponent(countryCode)}/account`)
}

/**
 * Sign out (board #166). With "also sign out on my other devices", every
 * other session of the account is ended on the server first; this device is
 * signed out either way.
 */
export async function signOutAccount(countryCode: string, everywhere: boolean) {
  if (everywhere) {
    try {
      await fetch(`${BASE}/store/v1/account/sessions/end-others`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
          ...(await getAuthHeaders()),
          ...(await forwardedClient()),
        },
        body: "{}",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      // Still sign this device out; the shopper can try "everywhere" again after signing in.
    }
  }
  await signout(countryCode)
}
