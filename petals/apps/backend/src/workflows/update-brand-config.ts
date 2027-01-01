import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { replaceJson } from "../lib/replace-json"
import { BRAND_CONFIG_MODULE } from "../modules/brand-config"
import type BrandConfigModuleService from "../modules/brand-config/service"

export type UpdateBrandConfigInput = {
  id: string
  update: {
    name?: string
    domain?: string | null
    legal_name?: string | null
    head_office_address?: string | null
    branch_addresses?: string[] | null
    theme_key?: string
    return_window_days?: number
    return_rules?: Record<string, unknown> | null
    shipping_rules?: Record<string, unknown> | null
    dispatch_rules?: Record<string, unknown> | null
    cod_enabled?: boolean
    cod_rules?: Record<string, unknown> | null
    max_shopper_sessions?: number
    support_email?: string | null
    support_phone?: string | null
    support_whatsapp?: string | null
    grievance_officer?: Record<string, unknown> | null
    notification_templates?: Record<string, unknown> | null
  }
}

/** The update, with each JSON column replaced as a whole rather than merged into the stored one (EC-306). */
const replacing = (stored: Record<string, unknown>, update: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(update).map(([key, value]) => [key, replaceJson(stored[key], value)]))

const updateBrandConfigStep = createStep(
  "update-brand-config",
  async ({ id, update }: UpdateBrandConfigInput, { container }) => {
    const service: BrandConfigModuleService = container.resolve(BRAND_CONFIG_MODULE)
    const before = await service.retrieveBrandConfig(id)
    // The generated type calls every JSON column an object; branch_addresses is a list.
    const after = await service.updateBrandConfigs({ id, ...replacing(before, update as Record<string, unknown>) })
    // Keep only the changed keys so compensation restores exactly those.
    const previous = Object.fromEntries(
      Object.keys(update).map((key) => [key, before[key as keyof typeof before]])
    )
    return new StepResponse(after, { id, previous })
  },
  async (data, { container }) => {
    if (!data) {
      return
    }
    const service: BrandConfigModuleService = container.resolve(BRAND_CONFIG_MODULE)
    await service.updateBrandConfigs({ id: data.id, ...replacing(await service.retrieveBrandConfig(data.id), data.previous) })
  }
)

export const updateBrandConfigWorkflow = createWorkflow(
  "update-brand-config",
  (input: UpdateBrandConfigInput) => {
    const config = updateBrandConfigStep(input)
    return new WorkflowResponse(config)
  }
)
