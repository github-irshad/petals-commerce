import { getAttributeSetForCategory, getAttributeSetForProduct } from "../lib/attributes"
import { createStep, createWorkflow, StepResponse, transform, when, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createProductsWorkflow, updateProductsWorkflow, updateProductVariantsWorkflow, uploadFilesWorkflow } from "@medusajs/medusa/core-flows"
import { PACKAGE_KEYS, packageOf, type PackageSize } from "../lib/package-size"
import SellerProductLink from "../links/seller-product"
import { loadDeclarationState } from "../lib/declaration"
import { moveListingWorkflow } from "./product-listing"

/**
 * Seller Centre product create and edit (board #28). The seller always
 * comes from the signed-in session; every step re-checks that the product
 * belongs to them. New products start as drafts and go live only through
 * review (#104). Stock is kept at the seller's own stock location.
 */
type Container = { resolve: (k: string) => any }

export async function assertSellerOwnsProduct(container: Container, sellerId: string, productId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: SellerProductLink.entryPoint,
    fields: ["product_id"],
    filters: { seller_id: sellerId, product_id: productId },
  })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
}

// ---------------------------------------------------------------------------
// Stock at the seller's location
// ---------------------------------------------------------------------------

type StockInput = { location_id: string; levels: { variant_id: string; quantity: number }[] }
type StockUndo = { location_id: string; created: string[]; updated: { inventory_item_id: string; stocked_quantity: number }[] }

export const setSellerStockStep = createStep(
  "set-seller-stock",
  async (input: StockInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const inventory = container.resolve(Modules.INVENTORY)
    const undo: StockUndo = { location_id: input.location_id, created: [], updated: [] }
    if (!input.levels.length) return new StepResponse(undefined, undo)
    const { data: variants } = await query.graph({
      entity: "product_variant",
      fields: ["id", "inventory_items.inventory_item_id"],
      filters: { id: input.levels.map((l) => l.variant_id) },
    })
    for (const level of input.levels) {
      const v = variants.find((x: { id: string }) => x.id === level.variant_id)
      const itemId = v?.inventory_items?.[0]?.inventory_item_id as string | undefined
      if (!itemId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This variant doesn't track stock.")
      const [existing] = await inventory.listInventoryLevels({ inventory_item_id: itemId, location_id: input.location_id })
      if (existing) {
        undo.updated.push({ inventory_item_id: itemId, stocked_quantity: existing.stocked_quantity })
        await inventory.updateInventoryLevels([{ inventory_item_id: itemId, location_id: input.location_id, stocked_quantity: level.quantity }])
      } else {
        const [created] = await inventory.createInventoryLevels([
          { inventory_item_id: itemId, location_id: input.location_id, stocked_quantity: level.quantity },
        ])
        undo.created.push(created.id)
      }
    }
    return new StepResponse(undefined, undo)
  },
  async (undo: StockUndo | undefined, { container }) => {
    if (!undo) return
    const inventory = container.resolve(Modules.INVENTORY)
    if (undo.updated.length) {
      await inventory.updateInventoryLevels(undo.updated.map((u) => ({ ...u, location_id: undo.location_id })))
    }
    if (undo.created.length) await inventory.deleteInventoryLevels(undo.created)
  }
)

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export type CreateSellerProductInput = {
  seller_id: string
  location_id: string
  sales_channel_ids: string[]
  product: {
    title: string
    subtitle?: string
    description?: string
    category_id: string
    hs_code?: string
    pick_note?: string
    options: { title: string; values: string[] }[]
    variants: ({ title: string; sku?: string; options: Record<string, string>; price: number; quantity: number } & PackageSize)[]
  }
}

/**
 * The category a seller picked, or a 400. A main category such as Women has
 * no product details of its own, only sub-categories: the product belongs in
 * one of those (EC-334).
 */
async function checkCategory(container: MedusaContainer, id: string) {
  const [category] = await container
    .resolve(Modules.PRODUCT)
    .listProductCategories({ id, is_active: true, is_internal: false }, { select: ["id"], relations: ["category_children"] })
  const set = category ? await getAttributeSetForCategory(container, id) : null
  if (!category || (!set && category.category_children.length > 0)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose one of the shop's categories.")
  }
  return set
}

const checkCategoryStep = createStep("check-seller-product-category", async (input: { category_id: string; stock: number }, { container }) => {
  const set = await checkCategory(container, input.category_id)
  // Skin and hair care: stock comes from batches added after the product is saved (#110).
  if (input.stock > 0 && set?.tracks_batches) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Stock for this category is added by batch after you save the product. Leave stock at 0.")
  }
  return new StepResponse(undefined)
})

const matchStockStep = createStep(
  "match-seller-product-stock",
  async ({ input, product_id }: { input: CreateSellerProductInput; product_id: string }, { container }) => {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "product_variant",
      fields: ["id", "options.value", "options.option.title"],
      filters: { product_id },
    })
    const key = (opts: Record<string, string>) => input.product.options.map((o) => opts[o.title]).join("|")
    const levels = data.map((v: { id: string; options?: ({ value: string; option?: { title: string } | null } | null)[] }) => {
      const opts = Object.fromEntries((v.options ?? []).filter(Boolean).map((o) => [o!.option?.title ?? "", o!.value]))
      const wanted = input.product.variants.find((w) => key(w.options) === key(opts))
      return { variant_id: v.id, quantity: wanted?.quantity ?? 0 }
    })
    return new StepResponse({ location_id: input.location_id, levels })
  }
)

export const createSellerProductWorkflow = createWorkflow("create-seller-product", (input: CreateSellerProductInput) => {
  checkCategoryStep(transform(input, (i) => ({ category_id: i.product.category_id, stock: i.product.variants.reduce((n, v) => n + v.quantity, 0) })))
  const created = createProductsWorkflow.runAsStep({
    input: transform(input, (i) => ({
      products: [
        {
          title: i.product.title,
          subtitle: i.product.subtitle || undefined,
          description: i.product.description || undefined,
          hs_code: i.product.hs_code || undefined,
          // Shown to Mike in the review; never on the shop (curation is his, #84).
          metadata: i.product.pick_note ? { seller_pick_note: i.product.pick_note } : undefined,
          status: "draft" as const,
          category_ids: [i.product.category_id],
          options: i.product.options,
          sales_channels: i.sales_channel_ids.map((id) => ({ id })),
          variants: i.product.variants.map((v, rank) => ({
            title: v.title,
            sku: v.sku,
            // Keep the seller's order (sizes S, M, L…) wherever variants are listed.
            variant_rank: rank,
            options: v.options,
            manage_inventory: true,
            ...packageOf(v),
            prices: [{ currency_code: "inr", amount: v.price }],
          })),
        },
      ],
      additional_data: { seller_id: i.seller_id },
    })),
  })
  // Match the created variants to the requested stock by their options.
  const stock = matchStockStep(transform({ input, created }, ({ input, created }) => ({ input, product_id: created[0].id })))
  setSellerStockStep(stock)
  return new WorkflowResponse(transform(created, (c) => ({ id: c[0].id })))
})

// ---------------------------------------------------------------------------
// Edit details: a live product goes back to review
// ---------------------------------------------------------------------------

export type UpdateSellerProductInput = {
  seller_id: string
  seller_user_id: string
  product_id: string
  update: { title?: string; subtitle?: string | null; description?: string | null; category_id?: string; hs_code?: string | null }
}

const checkEditStep = createStep("check-seller-product-edit", async (input: UpdateSellerProductInput, { container }) => {
  await assertSellerOwnsProduct(container, input.seller_id, input.product_id)
  if (input.update.category_id) await checkCategory(container, input.update.category_id)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["listing.status"],
    filters: { id: input.product_id },
  })
  // Nothing about a product may change while Mike is reviewing it, so what
  // he approves is what he saw. The seller takes it off review first.
  if (data[0]?.listing?.status === "pending") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product is waiting for review. Take it off review (deactivate) to edit it, then send it again.")
  }
  return new StepResponse({ live: data[0]?.listing?.status === "live" })
})

export const updateSellerProductWorkflow = createWorkflow("update-seller-product", (input: UpdateSellerProductInput) => {
  const state = checkEditStep(input)
  updateProductsWorkflow.runAsStep({
    input: transform(input, (i) => {
      const { category_id, ...rest } = i.update
      return {
        selector: { id: i.product_id },
        update: { ...rest, ...(category_id ? { category_ids: [category_id] } : {}) } as Record<string, unknown>,
      }
    }),
  })
  when(state, (s) => s.live).then(() => {
    moveListingWorkflow.runAsStep({
      input: transform(input, (i) => ({
        product_id: i.product_id,
        move: "edited" as const,
        actor: i.seller_user_id,
        actor_type: "seller" as const,
        reason: "The seller changed the product details.",
      })),
    })
  })
  return new WorkflowResponse(transform(state, (s) => ({ back_to_review: s.live })))
})

// ---------------------------------------------------------------------------
// Variant price, SKU and stock
// ---------------------------------------------------------------------------

export type UpdateSellerVariantInput = {
  seller_id: string
  product_id: string
  variant_id: string
  location_id: string
  price?: number
  sku?: string
  quantity?: number
} & PackageSize

const changesPackage = (i: PackageSize) => PACKAGE_KEYS.some((k) => i[k] !== undefined)

const checkVariantStep = createStep("check-seller-variant", async (input: UpdateSellerVariantInput, { container }) => {
  await assertSellerOwnsProduct(container, input.seller_id, input.product_id)
  const [variant] = await container
    .resolve(Modules.PRODUCT)
    .listProductVariants({ id: input.variant_id, product_id: input.product_id }, { select: ["id"] })
  if (!variant) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Variant not found.")
  if (input.quantity !== undefined) {
    // Skin and hair care stock is the sum of on-sale batches (#110).
    const set = await getAttributeSetForProduct(container, input.product_id)
    if (set?.tracks_batches) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Stock for this product is counted by batch. Add or correct a batch instead.")
    }
  }
  if (input.price !== undefined || input.sku !== undefined || changesPackage(input)) {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "product",
      fields: ["listing.status"],
      filters: { id: input.product_id },
    })
    // Stock can change any time; price, SKU and package size not while under review.
    if (data[0]?.listing?.status === "pending") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product is waiting for review. Take it off review to change its price, SKU or package size.")
    }
  }
  if (input.price !== undefined) {
    // Selling price can't exceed the declared MRP (#29).
    const { declaration } = await loadDeclarationState(container, input.product_id)
    const mrp = declaration?.mrp?.[input.variant_id]
    if (mrp && input.price > mrp) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `The selling price can't be above the MRP (₹${mrp}).`)
    }
  }
  return new StepResponse(undefined)
})

export const updateSellerVariantWorkflow = createWorkflow("update-seller-variant", (input: UpdateSellerVariantInput) => {
  checkVariantStep(input)
  when(input, (i) => i.price !== undefined || i.sku !== undefined || changesPackage(i)).then(() => {
    // A price move over 30% on a live product sends it back to review (listing-guard, #104).
    updateProductVariantsWorkflow.runAsStep({
      input: transform(input, (i) => ({
        selector: { id: i.variant_id, product_id: i.product_id },
        update: {
          ...(i.sku !== undefined ? { sku: i.sku } : {}),
          ...packageOf(i),
          ...(i.price !== undefined ? { prices: [{ currency_code: "inr", amount: i.price }] } : {}),
        },
      })),
    })
  })
  when(input, (i) => i.quantity !== undefined).then(() => {
    setSellerStockStep(
      transform(input, (i) => ({ location_id: i.location_id, levels: [{ variant_id: i.variant_id, quantity: i.quantity! }] }))
    )
  })
  return new WorkflowResponse(transform(input, (i) => ({ id: i.variant_id })))
})

// ---------------------------------------------------------------------------
// Photos (#30)
// ---------------------------------------------------------------------------

export const MAX_PRODUCT_IMAGES = 10

export type SellerPhotosInput = {
  seller_id: string
  seller_user_id: string
  product_id: string
  add?: { filename: string; content_base64: string }[]
  remove_image_id?: string
}

const checkPhotosStep = createStep("check-seller-product-photos", async (input: SellerPhotosInput, { container }) => {
  await assertSellerOwnsProduct(container, input.seller_id, input.product_id)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["thumbnail", "images.id", "images.url", "listing.status"],
    filters: { id: input.product_id },
  })
  const p = data[0]
  if (p?.listing?.status === "pending") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product is waiting for review. Take it off review to change its photos.")
  }
  const images = (p?.images ?? []) as { id: string; url: string }[]
  if (input.remove_image_id && !images.some((i) => i.id === input.remove_image_id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Photo not found.")
  }
  if (images.length + (input.add?.length ?? 0) > MAX_PRODUCT_IMAGES) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `A product can have up to ${MAX_PRODUCT_IMAGES} photos.`)
  }
  return new StepResponse({ images, thumbnail: (p?.thumbnail ?? null) as string | null, live: p?.listing?.status === "live" })
})

export const setSellerProductPhotosWorkflow = createWorkflow("set-seller-product-photos", (input: SellerPhotosInput) => {
  const state = checkPhotosStep(input)
  // Every image goes through the media file provider: checked, re-encoded to WebP, renamed.
  const uploaded = uploadFilesWorkflow.runAsStep({
    input: transform(input, (i) => ({
      files: (i.add ?? []).map((f) => ({ filename: f.filename, mimeType: "image/*", content: f.content_base64, access: "public" as const })),
    })),
  })
  updateProductsWorkflow.runAsStep({
    input: transform({ input, state, uploaded }, ({ input, state, uploaded }) => {
      const kept = state.images.filter((img) => img.id !== input.remove_image_id).map((img) => ({ url: img.url }))
      const added = (uploaded ?? []).map((f: { url: string }) => ({ url: f.url }))
      const images = [...kept, ...added]
      const removedUrl = state.images.find((img) => img.id === input.remove_image_id)?.url
      const thumbnail = !state.thumbnail || state.thumbnail === removedUrl ? images[0]?.url ?? null : state.thumbnail
      return { selector: { id: input.product_id }, update: { images, thumbnail } as Record<string, unknown> }
    }),
  })
  when(state, (s) => s.live).then(() => {
    moveListingWorkflow.runAsStep({
      input: transform(input, (i) => ({
        product_id: i.product_id,
        move: "edited" as const,
        actor: i.seller_user_id,
        actor_type: "seller" as const,
        reason: "The seller changed the product photos.",
      })),
    })
  })
  return new WorkflowResponse(transform({ state, uploaded }, ({ state, uploaded }) => ({ added: (uploaded ?? []).length, back_to_review: state.live })))
})
