import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { ATTRIBUTE_SET_MODULE } from "../modules/attribute-set"
import type AttributeSetModuleService from "../modules/attribute-set/service"
import ProductAttributeValueLink from "../links/product-attribute-value"
import { buildAttributeSchema, getAttributeSetForProduct } from "../lib/attributes"

export type SetProductAttributesInput = {
  product_id: string
  values: Record<string, unknown>
}

type Snapshot = { attribute_id: string; value: unknown }[]

// Values are stored as raw JSON (string, number, boolean or string[]); the
// model's json() type says object, so cast at the service boundary.
type ValueRows = { attribute_id: string; value: Record<string, unknown> }[]
const asRows = (rows: Snapshot) => rows as unknown as ValueRows

const validateStep = createStep(
  "validate-product-attributes",
  async ({ product_id, values }: SetProductAttributesInput, { container }) => {
    const set = await getAttributeSetForProduct(container, product_id)
    if (!set) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Add the product to a category with an attribute set first."
      )
    }
    const parsed = buildAttributeSchema(set.attributes).safeParse(values)
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((i) => `${i.path.join(".") || "values"}: ${i.message}`)
        .join("; ")
      throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
    }
    const byCode = new Map(set.attributes.map((a) => [a.code, a.id]))
    const rows = Object.entries(parsed.data as Record<string, unknown>)
      .filter(([, value]) => value !== undefined)
      .map(([code, value]) => ({ attribute_id: byCode.get(code)!, value }))
    return new StepResponse(rows)
  }
)

const replaceValuesStep = createStep(
  "replace-product-attribute-values",
  async (
    { product_id, rows }: { product_id: string; rows: Snapshot },
    { container }
  ) => {
    const service: AttributeSetModuleService = container.resolve(ATTRIBUTE_SET_MODULE)
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    const query = container.resolve(ContainerRegistrationKeys.QUERY)

    const { data: existing } = await query.graph({
      entity: ProductAttributeValueLink.entryPoint,
      fields: ["attribute_value.id", "attribute_value.value", "attribute_value.attribute_id"],
      filters: { product_id },
    })
    const previous: Snapshot = existing
      .map((row: { attribute_value?: { attribute_id: string; value: unknown } }) => row.attribute_value)
      .filter(Boolean)
      .map((v) => ({ attribute_id: v!.attribute_id, value: v!.value }))
    const previousIds = existing
      .map((row: { attribute_value?: { id: string } }) => row.attribute_value?.id)
      .filter((id): id is string => Boolean(id))

    if (previousIds.length) {
      await link.dismiss(
        previousIds.map((id) => ({
          [Modules.PRODUCT]: { product_id },
          [ATTRIBUTE_SET_MODULE]: { attribute_value_id: id },
        }))
      )
      await service.deleteAttributeValues(previousIds)
    }

    const created = rows.length ? await service.createAttributeValues(asRows(rows)) : []
    if (created.length) {
      await link.create(
        created.map((v) => ({
          [Modules.PRODUCT]: { product_id },
          [ATTRIBUTE_SET_MODULE]: { attribute_value_id: v.id },
        }))
      )
    }
    return new StepResponse(created, { product_id, createdIds: created.map((v) => v.id), previous })
  },
  async (data, { container }) => {
    if (!data) return
    const service: AttributeSetModuleService = container.resolve(ATTRIBUTE_SET_MODULE)
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    if (data.createdIds.length) {
      await link.dismiss(
        data.createdIds.map((id) => ({
          [Modules.PRODUCT]: { product_id: data.product_id },
          [ATTRIBUTE_SET_MODULE]: { attribute_value_id: id },
        }))
      )
      await service.deleteAttributeValues(data.createdIds)
    }
    if (data.previous.length) {
      const restored = await service.createAttributeValues(asRows(data.previous))
      await link.create(
        restored.map((v) => ({
          [Modules.PRODUCT]: { product_id: data.product_id },
          [ATTRIBUTE_SET_MODULE]: { attribute_value_id: v.id },
        }))
      )
    }
  }
)

/**
 * Validates a product's attribute values against its category's set and
 * replaces the stored values. Nothing is saved when validation fails.
 */
export const setProductAttributesWorkflow = createWorkflow(
  "set-product-attributes",
  (input: SetProductAttributesInput) => {
    const rows = validateStep(input)
    const values = replaceValuesStep({ product_id: input.product_id, rows })
    return new WorkflowResponse(values)
  }
)
