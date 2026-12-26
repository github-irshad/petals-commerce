import type { MedusaRequest } from "@medusajs/framework/http"

/** "Chrome on Android" from a browser's user agent; only words from these lists, never the text itself (#206). */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").slice(0, 400)
  const find = (list: [RegExp, string][]) => list.find(([re]) => re.test(ua))?.[1]
  // Order matters: Edge, Samsung and Opera also say Chrome, and Chrome also says Safari.
  const browser = find([
    [/Edg(e|A|iOS)?\//, "Edge"],
    [/SamsungBrowser\//, "Samsung Internet"],
    [/OPR\/|Opera/, "Opera"],
    [/Firefox\/|FxiOS\//, "Firefox"],
    [/Chrome\/|CriOS\//, "Chrome"],
    [/Safari\//, "Safari"],
  ])
  const system = find([
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Windows/, "Windows"],
    [/Macintosh|Mac OS X/, "Mac"],
    [/CrOS/, "Chromebook"],
    [/Linux/, "Linux"],
  ])
  if (browser && system) return `${browser} on ${system}`
  return browser ?? system ?? "Unknown device"
}

/** The shopper's device. Sign-in comes from the storefront's server, which passes the browser on in x-sbm-client-ua. */
export const requestDevice = (req: MedusaRequest) => deviceLabel(req.get("x-sbm-client-ua") ?? req.get("user-agent"))
