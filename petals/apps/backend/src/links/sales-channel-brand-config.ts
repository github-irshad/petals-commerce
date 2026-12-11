import SalesChannelModule from "@medusajs/medusa/sales-channel"
import { defineLink } from "@medusajs/framework/utils"
import BrandConfigModule from "../modules/brand-config"

// One brand config per sales channel (ADR-002).
export default defineLink(
  SalesChannelModule.linkable.salesChannel,
  BrandConfigModule.linkable.brandConfig
)
