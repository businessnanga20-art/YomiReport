import "server-only"

import { createHash, createHmac } from "node:crypto"

/** Erreur renvoyée par le moteur, avec un message français affichable. */
export class EngineError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message)
  }
}

/** Réveille le moteur s'il est en veille (route publique, sans donnée). N'échoue jamais. */
export async function wakeEngine(): Promise<void> {
  const base = (process.env.ENGINE_URL ?? "").replace(/\/$/, "")
  if (!base) return
  try {
    await fetch(`${base}/health`, { signal: AbortSignal.timeout(90_000), cache: "no-store" })
  } catch {
    /* le traitement reste dans la file et sera repris au prochain réveil */
  }
}

/**
 * Appel signé au moteur Python (jamais depuis le navigateur).
 * Signature : HMAC-SHA256(ENGINE_SECRET, "{ts}.{METHOD}.{path}.{sha256(corps)}").
 */
export async function engineFetch<T>(
  path: string,
  body?: unknown,
  { method = "POST", timeoutMs = 120_000 }: { method?: string; timeoutMs?: number } = {}
): Promise<T> {
  const base = (process.env.ENGINE_URL ?? "").replace(/\/$/, "")
  const secret = process.env.ENGINE_SECRET ?? ""
  if (!base || !secret) throw new EngineError("Le moteur de traitement n'est pas configuré.", 503)

  const fullPath = `/internal${path}`
  const payload = body === undefined ? "" : JSON.stringify(body)
  const ts = Math.floor(Date.now() / 1000).toString()
  const bodyHash = createHash("sha256").update(payload).digest("hex")
  const signature = createHmac("sha256", secret).update(`${ts}.${method.toUpperCase()}.${fullPath}.${bodyHash}`).digest("hex")

  let res: Response
  try {
    res = await fetch(`${base}${fullPath}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Engine-Timestamp": ts,
        "X-Engine-Signature": signature,
      },
      body: payload || undefined,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    })
  } catch {
    throw new EngineError("Le moteur de traitement ne répond pas. Réessayez dans un instant.", 503)
  }

  if (!res.ok) {
    let detail = "Le traitement a échoué."
    try {
      const data = (await res.json()) as { detail?: unknown }
      if (typeof data.detail === "string") detail = data.detail
    } catch {
      /* corps non JSON */
    }
    throw new EngineError(detail, res.status)
  }
  const type = res.headers.get("content-type") ?? ""
  if (type.includes("application/json")) return (await res.json()) as T
  return (await res.arrayBuffer()) as T
}
