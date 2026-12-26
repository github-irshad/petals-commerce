import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { BRAND_CONFIG_MODULE } from "../modules/brand-config"
import type BrandConfigModuleService from "../modules/brand-config/service"

export type UpdateBrandConfigInput = {
  id: string
  update: {
    name?: string
    domain?: string | null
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

const updateBrandConfigStep = createStep(
  "update-brand-config",
  async ({ id, update }: UpdateBrandConfigInput, { container }) => {
    const service: BrandConfigModuleService = container.resolve(BRAND_CONFIG_MODULE)
    const before = await service.retrieveBrandConfig(id)
    const after = await service.updateBrandConfigs({ id, ...update })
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
    await service.updateBrandConfigs({ id: data.id, ...data.previous })
  }
)

export const updateBrandConfigWorkflow = createWorkflow(
  "update-brand-config",
  (input: UpdateBrandConfigInput) => {
    const config = updateBrandConfigStep(input)
    return new WorkflowResponse(config)
  }
)
