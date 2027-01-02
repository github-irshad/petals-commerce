import { AUDIENCES, SUITABLE_FOR } from "./catalogue"

/**
 * Who a product suits (EC-343). Footwear, bags and accessories are one
 * category each, for everyone; the product's "Suitable for" says Women, Men
 * or both. Any category whose attribute set has that field works this way:
 * the menus list it under Women and Men, and those show its products too.
 */

/** SQL: category `c` (or one above it) has the "Suitable for" field `a`. Without this, the answer of a product that has since moved to another category would still count. */
const HAS_FIELD = `exists (select 1 from product_product_category_attribute_set_attribute_set cl
  where cl.deleted_at is null and cl.attribute_set_id = a.attribute_set_id and cl.product_category_id = any(string_to_array(c.mpath, '.')))`

/** SQL condition on product `p`: what it suits meets `test`, a condition on `suits.name`. */
export const suitsSql = (test: string) => `exists (select 1
  from product_category_product pcp
  join product_category c on c.id = pcp.product_category_id and c.deleted_at is null and c.is_active and not c.is_internal
  join product_product_attribute_set_attribute_value l on l.product_id = pcp.product_id and l.deleted_at is null
  join attribute_value av on av.id = l.attribute_value_id and av.deleted_at is null
  join attribute a on a.id = av.attribute_id and a.deleted_at is null and a.code = '${SUITABLE_FOR}' and ${HAS_FIELD}
  cross join lateral jsonb_array_elements_text(av.value) as suits(name)
  where pcp.product_id = p.id and ${test})`

/** "Women" for the main category Women, by its handle; the admin may have given it another name. */
export const audienceOf = (handle: string): string | null => AUDIENCES[handle] ?? null
