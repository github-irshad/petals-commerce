import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { suitsSql } from "./suitable-for"

/**
 * Shop search (EC-337): every word must be found in the product's name, its
 * texts, its brand, its categories or who it suits ("women linen shirt"). A word no product
 * has is taken for a typing mistake and becomes the nearest word the shop
 * does have ("shrit" finds shirts).
 *
 * This file is all there is to it: the listing only calls `searchTerms` and
 * `matches`. A search engine could later answer with product ids instead
 * (see `onlyIds` in store-listing.ts) without touching the rest.
 */

const MAX_WORDS = 8
/** Shorter words are too often one letter away from a different thing (sock, sack). */
const MIN_TO_CORRECT = 5
const SMALL_WORDS = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"])

export function searchWords(q: string): string[] {
  const all = [...new Set(q.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean))]
  const useful = all.filter((w) => !SMALL_WORDS.has(w) && (w.length > 1 || /\d/.test(w)))
  return (useful.length ? useful : all).slice(0, MAX_WORDS)
}

/** "shirts" → "shirt", "dresses" → "dress", "accessories" → "accessory". */
export function singular(word: string): string {
  if (word.length < 4 || /(ss|us|is)$/.test(word)) return word
  if (/ies$/.test(word) && word.length > 4) return `${word.slice(0, -3)}y`
  if (/(ss|sh|ch|x)es$/.test(word)) return word.slice(0, -2)
  return word.endsWith("s") ? word.slice(0, -1) : word
}

/** Patterns for a word, or its singular as a whole word. In the name it may be anywhere ("shirt" finds Overshirt); elsewhere a word must start with it. Words hold only letters and digits, so nothing needs escaping. */
function patterns(word: string) {
  const one = singular(word)
  // "men" is inside "women", but never means it.
  const not = /^m[ea]n/.test(word) ? "(?<!wo)" : ""
  return {
    name: one === word ? `${not}${word}` : `${not}(${word}|${one.length > 3 ? "" : "\\m"}${one}\\M)`,
    text: one === word ? `\\m${word}` : `\\m(${word}|${one}\\M)`,
  }
}

/** The condition that product `p` has the word, and the one that its name has it. */
export function matches(word: string) {
  const { name, text } = patterns(word)
  return {
    inName: { sql: "p.title ~* ?", bind: [name] },
    anywhere: {
      sql: `(p.title ~* ? or p.subtitle ~* ? or p.description ~* ?
        or exists (select 1 from product_product_product_brand_product_brand sb
          join product_brand b on b.id = sb.product_brand_id and b.deleted_at is null
          where sb.product_id = p.id and sb.deleted_at is null and b.name ~* ?)
        or exists (select 1 from product_category_product sc
          join product_category c on c.id = sc.product_category_id and c.deleted_at is null and c.is_active and not c.is_internal
          join product_category up on up.id = any(string_to_array(c.mpath, '.')) and up.deleted_at is null
          where sc.product_id = p.id and up.name ~* ?
            -- "skin" means Skin care, not everything in Hair and skin.
            and (up.id = c.id or not exists (select 1 from product_category kid where kid.parent_category_id = up.id and kid.deleted_at is null and kid.name ~* ?)))
        or ${suitsSql("suits.name ~* ?")})`,
      bind: [name, text, text, text, text, text, text],
    },
  }
}

/** Letters to add, drop, change or swap to get from one word to the other; stops counting past `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let before: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    if (Math.min(...row) > max) return max + 1
    before = last
    last = row
  }
  return last[b.length]
}

/** The shop's word closest to a mistyped one: same first letter, one letter off (two in a long word), the more common one when equal. */
export function nearest(word: string, known: { word: string; uses: number }[]): string | null {
  const typed = singular(word)
  if (typed.length < MIN_TO_CORRECT || /\d/.test(typed)) return null
  const max = typed.length >= 8 ? 2 : 1
  let best: { word: string; off: number; uses: number } | null = null
  for (const k of known) {
    const w = singular(k.word)
    if (w[0] !== typed[0]) continue
    const off = distance(typed, w, max)
    if (off > max) continue
    if (!best || off < best.off || (off === best.off && k.uses > best.uses)) best = { word: w, off, uses: k.uses }
  }
  return best?.word ?? null
}

/** The words to look for, with typing mistakes corrected. `where` and `bind` say which products the shopper can see. */
export async function searchTerms(container: MedusaContainer, q: string, visible: { where: string[]; bind: unknown[] }): Promise<string[]> {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const words = searchWords(q)
  const where = visible.where.join(" and ")
  const toCheck = words.filter((w) => singular(w).length >= MIN_TO_CORRECT && !/\d/.test(w))
  if (!toCheck.length) return words
  const tests = toCheck.map((w) => matches(w).anywhere)
  const { rows: [found] } = await knex.raw(
    `select ${tests.map((t, i) => `exists (select 1 from product p where ${where} and ${t.sql}) as w${i}`).join(", ")}`,
    tests.flatMap((t) => [...visible.bind, ...t.bind]) as never
  )
  const unknown = toCheck.filter((_, i) => !found[`w${i}`])
  if (!unknown.length) return words
  const { rows: known } = await knex.raw(
    `with visible as (select p.id, p.title from product p where ${where}),
     names as (
       select title as name from visible
       union all
       select b.name from visible v join product_product_product_brand_product_brand sb on sb.product_id = v.id and sb.deleted_at is null
         join product_brand b on b.id = sb.product_brand_id and b.deleted_at is null
       union all
       select c.name from visible v join product_category_product sc on sc.product_id = v.id
         join product_category c on c.id = sc.product_category_id and c.deleted_at is null and c.is_active and not c.is_internal
     )
     select word, count(*)::int as uses from names, regexp_split_to_table(lower(name), '[^[:alnum:]]+') as word
     where length(word) >= ${MIN_TO_CORRECT - 1} group by word order by word`,
    visible.bind as never
  )
  const corrected = new Map(unknown.map((w) => [w, nearest(w, known)]))
  return words.map((w) => corrected.get(w) ?? w)
}
