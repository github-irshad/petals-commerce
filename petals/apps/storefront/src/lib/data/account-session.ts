"use server"

import { redirect } from "next/navigation"
import { removeAuthToken } from "./cookies"

/** Session expired (board #161/#166): clear the stale token, then show sign-in. */
export async function signInAgain(countryCode: string) {
  await removeAuthToken()
  redirect(`/${encodeURIComponent(countryCode)}/account`)
}
