import "server-only"

import { createClient } from "@/lib/supabase/server"

/** Catégories du journal d'activité (préfixes d'action). */
export const ACTION_CATEGORIES: Record<string, { label: string; patterns: string[] }> = {
  connexions: { label: "Connexions", patterns: ["auth.%"] },
  imports: { label: "Imports", patterns: ["dataset.import%", "%.imported", "kobo.%"] },
  exports: { label: "Exports", patterns: ["%export%"] },
  suppressions: { label: "Suppressions", patterns: ["%.deleted", "%.removed", "%delete%"] },
  roles: { label: "Changements de rôle", patterns: ["member.%"] },
  paiements: { label: "Paiements", patterns: ["payment.%", "admin.payment%"] },
  admin: { label: "Actions d'administration", patterns: ["admin.%"] },
}

export type JournalFilters = {
  organizationId?: string
  userId?: string
  category?: string
  from?: string
  to?: string
}

export function parseJournalFilters(params: Record<string, string | string[] | undefined>): JournalFilters {
  const s = (k: string) => (typeof params[k] === "string" ? (params[k] as string).trim() : "")
  const uuid = /^[0-9a-f-]{36}$/i
  const date = /^\d{4}-\d{2}-\d{2}$/
  return {
    organizationId: uuid.test(s("organisation")) ? s("organisation") : undefined,
    userId: uuid.test(s("utilisateur")) ? s("utilisateur") : undefined,
    category: s("categorie") in ACTION_CATEGORIES ? s("categorie") : undefined,
    from: date.test(s("du")) ? s("du") : undefined,
    to: date.test(s("au")) ? s("au") : undefined,
  }
}

export function journalSearchParams(f: JournalFilters): string {
  const p = new URLSearchParams()
  if (f.organizationId) p.set("organisation", f.organizationId)
  if (f.userId) p.set("utilisateur", f.userId)
  if (f.category) p.set("categorie", f.category)
  if (f.from) p.set("du", f.from)
  if (f.to) p.set("au", f.to)
  return p.toString()
}

export type JournalEntry = {
  id: string
  organization_id: string | null
  user_id: string | null
  action: string
  entity: string | null
  entity_id: string | null
  details: unknown
  created_at: string
}

/** Lecture du journal (RLS : super-admin). `limit` ≤ 10 000. */
export async function queryJournal(f: JournalFilters, limit: number, offset = 0): Promise<{ rows: JournalEntry[]; total: number }> {
  const supabase = await createClient()
  let q = supabase
    .from("activity_log")
    .select("id, organization_id, user_id, action, entity, entity_id, details, created_at", { count: "exact" })
    .order("created_at", { ascending: false })
  if (f.organizationId) q = q.eq("organization_id", f.organizationId)
  if (f.userId) q = q.eq("user_id", f.userId)
  if (f.category) q = q.or(ACTION_CATEGORIES[f.category].patterns.map((p) => `action.like.${p.replaceAll("%", "*")}`).join(","))
  if (f.from) q = q.gte("created_at", `${f.from}T00:00:00Z`)
  if (f.to) q = q.lte("created_at", `${f.to}T23:59:59Z`)
  const { data, count } = await q.range(offset, offset + Math.min(limit, 10_000) - 1)
  return { rows: (data ?? []) as JournalEntry[], total: count ?? 0 }
}
