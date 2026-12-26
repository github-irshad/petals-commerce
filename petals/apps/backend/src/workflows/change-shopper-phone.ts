import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { Modules } from "@medusajs/framework/utils"
import { endOtherSessions } from "../lib/shopper-session"

/*
 * Change mobile number (board #162), once the new number's code is checked:
 * move the sign-in identity, then the customer's phone, then end every other
 * session. If a step fails the earlier ones are undone (a number taken by
 * another account in the meantime fails on the identity's unique index).
 */
type Input = { customer_id: string; provider_identity_id: string; identity_id: string; from: string; to: string; keep_session: string | null }

const changePhoneIdentityStep = createStep(
  "change-phone-identity",
  async (input: Input, { container }) => {
    await container.resolve(Modules.AUTH).updateProviderIdentities([{ id: input.provider_identity_id, entity_id: input.to }] as never)
    return new StepResponse(undefined, input)
  },
  async (input, { container }) => {
    if (!input) return
    await container.resolve(Modules.AUTH).updateProviderIdentities([{ id: input.provider_identity_id, entity_id: input.from }] as never)
  }
)

const changePhoneCustomerStep = createStep(
  "change-phone-customer",
  async (input: Input, { container }) => {
    await container.resolve(Modules.CUSTOMER).updateCustomers(input.customer_id, { phone: input.to })
    return new StepResponse(undefined, input)
  },
  async (input, { container }) => {
    if (!input) return
    await container.resolve(Modules.CUSTOMER).updateCustomers(input.customer_id, { phone: input.from })
  }
)

const changePhoneSessionsStep = createStep("change-phone-sessions", async (input: Input, { container }) => {
  await endOtherSessions(container, input.identity_id, input.keep_session)
  return new StepResponse(undefined)
})

export const changeShopperPhoneWorkflow = createWorkflow("change-shopper-phone", (input: Input) => {
  changePhoneIdentityStep(input)
  changePhoneCustomerStep(input)
  changePhoneSessionsStep(input)
  return new WorkflowResponse(undefined)
})
