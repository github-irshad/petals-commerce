import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createStockLocationsWorkflow, linkSalesChannelsToStockLocationWorkflow } from "@medusajs/medusa/core-flows"
import SellerStockLocationLink from "../links/seller-stock-location"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/** Sales channels of every brand (ADR-002); seller products are sold in these. */
export async function brandSalesChannelIds(container: MedusaContainer): Promise<string[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "brand_config", fields: ["sales_channel.id"] })
  return data.map((b: { sales_channel?: { id: string } | null }) => b.sales_channel?.id).filter((id): id is string => !!id)
}

/**
 * The seller's stock location (board #28): their pickup address as a Medusa
 * stock location, linked to the seller and to the brands' sales channels.
 * Made on first use from the saved pickup address; reused after that.
 */
export async function ensureSellerStockLocation(container: MedusaContainer, sellerId: string): Promise<string> {
  // One location per seller even when two products are created at once.
  const locking = container.resolve(Modules.LOCKING)
  return locking.execute(`seller-stock-location:${sellerId}`, () => findOrCreate(container, sellerId), { timeout: 10 })
}

/** The seller's stock location, or null if none yet (never creates one). */
export async function findSellerStockLocation(container: MedusaContainer, sellerId: string): Promise<string | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: SellerStockLocationLink.entryPoint,
    fields: ["stock_location_id"],
    filters: { seller_id: sellerId },
  })
  return (data[0]?.stock_location_id as string | undefined) ?? null
}

async function findOrCreate(container: MedusaContainer, sellerId: string): Promise<string> {
  const found = await findSellerStockLocation(container, sellerId)
  if (found) return found

  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const seller = await sellers.retrieveSeller(sellerId, { relations: ["addresses"] })
  const pickup = (seller.addresses ?? []).find((a) => a?.type === "pickup")
  const { result } = await createStockLocationsWorkflow(container).run({
    input: {
      locations: [
        {
          name: `${seller.display_name} – pickup`,
          address: {
            address_1: pickup?.address_1 ?? "",
            address_2: pickup?.address_2 ?? undefined,
            city: pickup?.city ?? seller.city ?? "",
            province: pickup?.state ? `in-${pickup.state.toLowerCase()}` : undefined,
            postal_code: pickup?.pincode ?? undefined,
            country_code: "IN",
          },
        },
      ],
    },
  })
  const locationId = result[0].id
  await container.resolve(ContainerRegistrationKeys.LINK).create({
    [SELLER_MODULE]: { seller_id: sellerId },
    [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
  })
  const channels = await brandSalesChannelIds(container)
  if (channels.length) {
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: locationId, add: channels } })
  }
  return locationId
}
