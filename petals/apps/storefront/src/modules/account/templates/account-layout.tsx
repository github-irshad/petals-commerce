import React from "react"
import { HttpTypes } from "@medusajs/types"
import AccountHubNav from "../components/account-hub-nav"

interface AccountLayoutProps {
  customer: HttpTypes.StoreCustomer | null
  children: React.ReactNode
}

/**
 * Account hub (board #161, design: Account): side nav beside the page on
 * desktop, tabs above it on phones. Signed out: the sign-in screens alone.
 */
const AccountLayout: React.FC<AccountLayoutProps> = ({ customer, children }) => {
  if (!customer) {
    return (
      <div className="flex-1" data-testid="account-page">
        {children}
      </div>
    )
  }
  return (
    <div className="flex-1" data-testid="account-page">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-8 sm:px-8 lg:flex-row lg:items-start lg:gap-16 lg:py-12">
        <AccountHubNav firstName={customer.first_name} phone={customer.phone} />
        <section className="min-w-0 flex-1">{children}</section>
      </div>
    </div>
  )
}

export default AccountLayout
