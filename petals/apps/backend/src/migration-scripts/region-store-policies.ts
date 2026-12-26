import { MedusaContainer } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows";
import { INDIA } from "../lib/india-tax";
import { DEFAULT_REGION_STORE_POLICIES } from "../lib/region-store-policies";

export default async function regionStorePolicies({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);

  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "name", "metadata"],
  });

  for (const region of regions) {
    // These are sample values for Medusa's starter regions. India's return and
    // delivery terms come from the brand settings and the delivery rules (EC-254).
    if (region.name === INDIA.regionName) {
      continue;
    }
    const metadata = region.metadata ?? {};
    const missing = Object.fromEntries(
      Object.entries(DEFAULT_REGION_STORE_POLICIES).filter(([key]) => metadata[key] === undefined)
    );
    if (!Object.keys(missing).length) {
      continue;
    }

    await updateRegionsWorkflow(container).run({
      input: {
        selector: { id: region.id },
        update: { metadata: { ...metadata, ...missing } },
      },
    });
    logger.info(`Added store policy defaults to region "${region.name}"`);
  }
}
