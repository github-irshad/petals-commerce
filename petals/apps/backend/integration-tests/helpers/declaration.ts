/** Fills a product's Legal Metrology details (#29) so it can be submitted and approved in tests. */
export async function declare(
  api: { get: Function; post: Function },
  productId: string,
  admin: { headers: Record<string, string> },
  mrp = 99_999
) {
  const { data } = await api.get(`/admin/products/${productId}?fields=variants.id`, admin)
  await api.post(
    `/admin/v1/products/${productId}/declaration`,
    {
      generic_name: "Test product",
      manufacturer: { name: "Kochi Looms Pvt Ltd", address: "12 Loom Street, Kochi 682002" },
      country_of_origin: "IN",
      net_quantity: { value: 1, unit: "piece" },
      consumer_care: { name: "Kochi Looms care", phone: "9847012345", email: "care@kochi.test", address: "12 Loom Street, Kochi" },
      mrp: Object.fromEntries(data.product.variants.map((v: { id: string }) => [v.id, mrp])),
    },
    admin
  )
}
