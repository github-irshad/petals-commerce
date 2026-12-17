"use server"

import { redirect } from "next/navigation"
import { forwardedClient } from "@lib/forwarded-client"
import { revalidateTag } from "next/cache"
import { sdk } from "@lib/config"
import { endSession, getAuthHeaders, getCacheTag, removeAuthToken, removeCartId } from "./cookies"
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
export async function signOutAccount(countryCode: string, everywhere: boolean): Promise<{ ok: false; message: string; signedOut?: boolean } | void> {
  if (everywhere) {
    // Fail closed: if the other sessions can't be ended, say so and keep this
    // device signed in, rather than letting the shopper think they're all out.
    const failed = { ok: false as const, message: "We couldn't sign out your other devices. Please try again." }
    try {
      const res = await fetch(`${BASE}/store/v1/account/sessions/end-others`, {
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
      if (res.status === 401) {
        // This session had already ended, possibly because someone else signed out
        // everywhere and still holds a session. Sign this device out (keeping the
        // "was signed in" marker, so the account shows "session expired") and say
        // the other devices could not be confirmed as signed out.
        await sdk.auth.logout().catch(() => undefined)
        await removeAuthToken()
        await removeCartId()
        revalidateTag(await getCacheTag("customers"), { expire: 0 })
        revalidateTag(await getCacheTag("carts"), { expire: 0 })
        return {
          ok: false,
          signedOut: true,
          message: "Your session had already ended, so we couldn't sign out your other devices. Sign in again and choose “Also sign out on my other devices”.",
        }
      }
      if (!res.ok) return failed
    } catch {
      return failed
    }
  }
  await signout(countryCode)
}
