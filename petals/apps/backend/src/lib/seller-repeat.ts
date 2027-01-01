import type { MedusaRequest } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { lookupHash } from "./sensitive-data"

/*
 * Repeat accounts (board #130): which suspended sellers and rejected
 * applicants (EC-260) an application shares details with. Worked out when an
 * admin looks, so a seller suspended later counts too. It only flags: people share phones and
 * computers, so our team decides, and the applicant is never told.
 */

export const REPEAT_SIGNALS = ["pan", "gstin", "bank_account", "phone", "email", "device"] as const
export type RepeatSignal = (typeof REPEAT_SIGNALS)[number]
export type RepeatMatch = { seller_id: string; display_name: string; legal_name: string | null; status: "suspended" | "rejected"; on: RepeatSignal[] }

/** GSTIN or PAN refused at sign-up because another seller has it (one seller per GSTIN and PAN). */
export type IdClash = { seller_id: string; on: "gstin" | "pan"; at: string }

/** A Gmail address reaches the same inbox with dots or a +tag, so both sides are compared without them. */
const inbox = (col: string) => {
  const local = `split_part(split_part(lower(trim(${col})), '@', 1), '+', 1)`
  const domain = `split_part(lower(trim(${col})), '@', 2)`
  return `case when ${domain} in ('gmail.com', 'googlemail.com') then replace(${local}, '.', '') || '@gmail.com' else ${local} || '@' || ${domain} end`
}
/** The last 10 digits, so +91 and spaces don't matter; anything shorter isn't a phone. */
const phone = (col: string) => `nullif(substring(regexp_replace(${col}, '\\D', '', 'g') from '.{10}$'), '')`

// Every detail a seller has given, old ones included. Column names only: no input is put into the SQL text.
const DETAILS = `
  select seller_id, 'phone' as kind, ${phone("phone")} as value from seller_user where phone is not null
  union select seller_id, 'phone', ${phone("phone")} from seller_address
  union select id, 'phone', ${phone("grievance_contact->>'phone'")} from seller where grievance_contact is not null
  union select seller_id, 'phone', ${phone("before->'contact'->>'phone'")} from seller_contact_change
  union select seller_id, 'email', ${inbox("email")} from seller_user
  union select id, 'email', ${inbox("grievance_contact->>'email'")} from seller where grievance_contact->>'email' like '%@%'
  union select seller_id, 'email', ${inbox("before->'contact'->>'email'")} from seller_contact_change where before->'contact'->>'email' like '%@%'
  union select seller_id, 'bank_account', left(ifsc, 4) || ':' || account_number_hash from seller_bank_account
  union select seller_id, 'device', device_hash from seller_device`

const MATCHES = `
  with detail as (${DETAILS}),
  hit as (
    select mine.seller_id, theirs.seller_id as other_id, mine.kind
    from detail mine join detail theirs on theirs.kind = mine.kind and theirs.value = mine.value and theirs.seller_id <> mine.seller_id
    where mine.seller_id = any(?)
    union
    select s.id, c->>'seller_id', c->>'on' from seller s, jsonb_array_elements(s.id_clashes) c where s.id = any(?)
  )
  select hit.seller_id, hit.kind, o.id as other_id, o.display_name, o.legal_name,
    case when o.status = 'suspended' then 'suspended' else 'rejected' end as status
  from hit join seller o on o.id = hit.other_id and (
    o.status = 'suspended'
    -- A seller who closed their own account is 'closed' too, but has no rejection.
    or (o.status = 'closed' and exists (
      select 1 from seller_check k where k.seller_id = o.id and k.type = 'decision' and k.status = 'rejected' and k.deleted_at is null
    ))
  )
  order by o.id`

/** Suspended sellers and rejected applicants each of these sellers shares details with (one query for the whole page). */
export async function repeatMatches(container: MedusaContainer, sellerIds: string[]): Promise<Map<string, RepeatMatch[]>> {
  const out = new Map<string, RepeatMatch[]>(sellerIds.map((id) => [id, []]))
  if (!sellerIds.length) return out
  const { rows } = await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(MATCHES, [sellerIds, sellerIds])
  for (const r of rows as { seller_id: string; kind: RepeatSignal; other_id: string; display_name: string; legal_name: string | null; status: RepeatMatch["status"] }[]) {
    const list = out.get(r.seller_id)!
    let m = list.find((x) => x.seller_id === r.other_id)
    if (!m) list.push((m = { seller_id: r.other_id, display_name: r.display_name, legal_name: r.legal_name, status: r.status, on: [] }))
    m.on.push(r.kind)
  }
  for (const list of out.values()) {
    for (const m of list) m.on.sort((a, b) => REPEAT_SIGNALS.indexOf(a) - REPEAT_SIGNALS.indexOf(b))
    list.sort((a, b) => b.on.length - a.on.length)
  }
  return out
}

const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const MAX_DEVICES = 50

/** Remembers the browser this seller uses, sent by the storefront as x-sbm-device. Never blocks the request. */
export async function rememberSellerDevice(req: MedusaRequest, sellerId: string): Promise<void> {
  const id = req.headers["x-sbm-device"]
  if (typeof id !== "string" || !DEVICE_ID.test(id)) return
  try {
    const sellers = req.scope.resolve(SELLER_MODULE) as SellerModuleService
    const device_hash = lookupHash(`device:${id}`)
    const [[known], [, count]] = await Promise.all([
      sellers.listSellerDevices({ seller_id: sellerId, device_hash }, { select: ["id"], take: 1 }),
      sellers.listAndCountSellerDevices({ seller_id: sellerId }, { select: ["id"], take: 1 }),
    ])
    if (!known && count < MAX_DEVICES) await sellers.createSellerDevices({ seller_id: sellerId, device_hash })
  } catch (e) {
    // Two requests at once can both add it: the unique index keeps one.
    req.scope.resolve(ContainerRegistrationKeys.LOGGER).debug(`Seller device not saved: ${(e as Error).message}`)
  }
}
