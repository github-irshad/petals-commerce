import type { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createStoresWorkflow } from "@medusajs/medusa/core-flows"
import { INDIA } from "../lib/india-tax"

/**
 * First script on a new database: creates the store record that the setup
 * scripts after it (India region, sales channel) build on. Nothing else, so a
 * new staging or production database has no sample products, sellers or regions
 * (EC-254). Demo products are opt-in: src/scripts/seed-sbm-demo.ts.
 *
 * Databases set up before EC-254 already ran the older version, which also
 * added Medusa's sample shop; scripts run once per database, so they keep it.
 */
export default async function initialDataSeed({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: stores } = await query.graph({ entity: "store", fields: ["id"] })
  if (stores.length) {
    return
  }
  await createStoresWorkflow(container).run({
    input: {
      stores: [
        {
          name: "Petals Commerce",
          supported_currencies: [{ currency_code: INDIA.currencyCode, is_default: true }],
        },
      ],
    },
  })
  container.resolve(ContainerRegistrationKeys.LOGGER).info("Created the store.")
}
