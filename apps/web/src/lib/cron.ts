import "server-only"

import { timingSafeEqual } from "node:crypto"
import type { NextRequest } from "next/server"

/** Secret partagé CRON_SECRET des tâches planifiées. Sans secret configuré, l'accès est fermé. */
export function cronAuthorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false
  const header = request.headers.get("authorization")
  const given = header?.startsWith("Bearer ") ? header.slice(7) : request.headers.get("x-cron-secret")
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}
