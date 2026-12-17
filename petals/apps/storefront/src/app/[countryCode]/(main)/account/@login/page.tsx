import { Metadata } from "next"

import { retrieveCustomer } from "@lib/data/customer"
import LoginTemplate from "@modules/account/templates/login-template"

// Both account slots render, so this slot's title would also win on
// signed-in pages; it only applies when nobody is signed in.
export async function generateMetadata(): Promise<Metadata> {
  const customer = await retrieveCustomer().catch(() => null)
  return customer ? {} : { title: "Sign in", description: "Sign in or create an account with your mobile number." }
}

export default function Login() {
  return <LoginTemplate />
}
