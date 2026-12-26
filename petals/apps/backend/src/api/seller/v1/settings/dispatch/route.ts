import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { isoDate, todayInIndia } from "../../../../../lib/delivery/dates"
import { CUT_OFFS, DEFAULT_CUT_OFF, DEFAULT_SHIPS_IN_DAYS, DEFAULT_WORKING_DAYS, parseDispatchRules, parseDispatchSettings } from "../../../../../lib/dispatch"
import { getSellerContext } from "../../../../../lib/seller-context"
import { SELLER_MODULE } from "../../../../../modules/seller"
import type SellerModuleService from "../../../../../modules/seller/service"
import type { SellerDispatchSettingsType } from "../../validators"

async function view(container: MedusaContainer, sellerId: string, role: string) {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const [seller, { data: brands }] = await Promise.all([
    sellers.retrieveSeller(sellerId, { select: ["dispatch_settings", "vacation_from", "vacation_until"] }),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "brand_config", fields: ["dispatch_rules"] }),
  ])
  const today = isoDate(todayInIndia())
  // Every brand's platform holidays: a seller isn't tied to one brand (ADR-002). One line per date.
  const platform = new Map((brands as { dispatch_rules?: unknown }[]).flatMap((b) => parseDispatchRules(b.dispatch_rules).holidays).map((h) => [h.date, h]))
  const settings = parseDispatchSettings(seller.dispatch_settings)
  // A vacation that is over is no longer shown; saving clears it.
  const vacation = seller.vacation_from && seller.vacation_until && seller.vacation_until > today ? { from: seller.vacation_from, until: seller.vacation_until } : null
  return {
    dispatch: {
      saved: !!settings,
      working_days: settings?.working_days ?? DEFAULT_WORKING_DAYS,
      cut_off: settings?.cut_off ?? DEFAULT_CUT_OFF,
      // null until the seller chooses: orders then get `default_days`.
      packing_days: settings?.packing_days ?? null,
      holidays: settings?.holidays ?? [],
      vacation,
    },
    platform_holidays: [...platform.values()].filter((h) => h.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
    default_days: DEFAULT_SHIPS_IN_DAYS,
    cut_offs: CUT_OFFS,
    can_edit: role === "owner",
  }
}

/** GET /seller/v1/settings/dispatch: when this seller works, packs and is away (#116). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, role } = await getSellerContext(req)
  res.json(await view(req.scope, sellerId, role))
}

/** POST /seller/v1/settings/dispatch: save it all together (owner only). Orders already placed keep their deadline. */
export async function POST(req: AuthenticatedMedusaRequest<SellerDispatchSettingsType>, res: MedusaResponse) {
  const { sellerId, role } = await getSellerContext(req)
  if (role !== "owner") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Only the account owner can change dispatch settings.")
  }
  const { vacation, working_days, cut_off, packing_days, holidays } = req.validatedBody
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  await sellers.updateSellers({
    id: sellerId,
    dispatch_settings: {
      working_days: [...working_days].sort((a, b) => a - b),
      cut_off,
      packing_days,
      holidays: [...holidays].sort((a, b) => a.date.localeCompare(b.date)),
    },
    vacation_from: vacation?.from ?? null,
    vacation_until: vacation?.until ?? null,
  })
  res.json(await view(req.scope, sellerId, role))
}
