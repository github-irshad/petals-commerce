const names = new Intl.DisplayNames(["en"], { type: "region" })

/** "CN" → "China"; the code itself if it isn't one we know (EC-285, E-Commerce Rules 6(5)(d)). */
export function countryName(code: string): string {
  try {
    return names.of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}
