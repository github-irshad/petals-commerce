import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Text } from "@medusajs/ui"

/**
 * Admin two-step sign-in is required (board #37). The admin shows a plain
 * "Access denied" to team members who haven't set it up yet, so the login
 * page and Profile say what to do.
 */
const TwoStepRequired = () => (
  <div className="px-6 py-4">
    <Text size="small" className="text-ui-fg-subtle">
      Two-step sign-in is required for the admin. After signing in, open Settings → Profile and turn on Two-factor
      authentication with an authenticator app. Keep your recovery codes somewhere safe.
    </Text>
  </div>
)

export const config = defineWidgetConfig({
  zone: ["login.after", "profile.details.before"],
})

export default TwoStepRequired
