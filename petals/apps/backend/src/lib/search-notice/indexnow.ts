import type { SearchNotifier } from "./index"

/**
 * IndexNow (indexnow.org): one message reaches Bing, Yandex, Naver, Seznam
 * and others; Google doesn't take part. The key isn't a secret from them:
 * they check it at /indexnow-key.txt on the shop (same INDEXNOW_KEY there).
 */
const ENDPOINT = "https://api.indexnow.org/indexnow"
const TIMEOUT_MS = 10_000

export function indexNow(key: string | undefined): SearchNotifier | null {
  if (!key || !/^[A-Za-z0-9-]{8,128}$/.test(key)) return null
  return {
    name: "IndexNow",
    async submit(origin, urls) {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: new URL(origin).host, key, keyLocation: `${origin}/indexnow-key.txt`, urlList: urls }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      // 202: received, key still to be checked
      if (res.status !== 200 && res.status !== 202) throw new Error(`status ${res.status}`)
    },
  }
}
