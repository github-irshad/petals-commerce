import { defineWidgetConfig } from "@medusajs/admin-sdk"

/**
 * Products > Categories is Medusa's own page. It indents sub-categories with a
 * padding on the first cell (38px, 52px, … per level), which another class on that cell
 * sets back to zero, so every level looks the same. This indents
 * the cell's content instead, and makes main categories bold.
 */
const first = 'td:first-child[style*="padding-left"]'
const CategoryListLevels = () => (
  <style>{`
    ${first} > a > div { padding-inline-start: 64px; }
    ${first}[style*="52px"] > a > div { padding-inline-start: 104px; }
    ${first}[style*="66px"] > a > div { padding-inline-start: 144px; }
    tr:has(> td:first-child > a[data-row-link]):not(:has(> ${first})) > td:first-child { font-weight: 600; }
  `}</style>
)

export const config = defineWidgetConfig({ zone: "product_category.list.before" })

export default CategoryListLevels
