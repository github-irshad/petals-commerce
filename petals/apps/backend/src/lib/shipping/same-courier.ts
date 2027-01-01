/** "Blue Dart Surface" and "bluedart" are the same courier. */
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "")
export const sameCourier = (given: string, avoided: string) => {
  const a = plain(avoided)
  return a.length > 0 && plain(given).includes(a)
}
