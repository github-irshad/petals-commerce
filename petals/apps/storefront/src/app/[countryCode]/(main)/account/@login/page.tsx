import { Metadata } from "next"

import LoginTemplate from "@modules/account/templates/login-template"

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in or create an account with your mobile number.",
}

export default function Login() {
  return <LoginTemplate />
}
