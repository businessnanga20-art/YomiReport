import "server-only"

import { createClient } from "@/lib/supabase/server"

/**
 * Lectures pour /admin. Elles passent par le client de l'utilisateur : la RLS
 * (super-admin) s'applique et ne donne accès qu'aux métadonnées, jamais au
 * contenu des fichiers. Toujours appeler requireSuperAdmin() avant.
 */

const MONTHS_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]

/** Les n derniers mois, du plus ancien au plus récent : clés « AAAA-MM » et libellés. */
export function lastMonths(n: number, now = new Date()): { key: string; label: string; start: Date }[] {
  const out: { key: string; label: string; start: Date }[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    out.push({
      key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      label: `${MONTHS_FR[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`,
      start: d,
    })
  }
  return out
}

export function monthKey(value: string | Date): string {
  const d = new Date(value)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

export type OrgDirectoryEntry = { id: string; name: string; status: string; createdAt: string }

/** Annuaire des organisations (id → nom), pour afficher des noms plutôt que des identifiants. */
export async function getOrgDirectory(): Promise<Map<string, OrgDirectoryEntry>> {
  const supabase = await createClient()
  const { data } = await supabase.from("organizations").select("id, name, status, created_at").order("name")
  return new Map((data ?? []).map((o) => [o.id, { id: o.id, name: o.name, status: o.status, createdAt: o.created_at }]))
}

export type AdminUser = {
  id: string
  email: string
  fullName: string | null
  status: string
  isSuperAdmin: boolean
  createdAt: string
  emailConfirmedAt: string | null
  lastSignInAt: string | null
  lastSeenAt: string | null
  signInCount: number
}

export async function getAdminUsers(): Promise<AdminUser[]> {
  const supabase = await createClient()
  const { data } = await supabase.rpc("admin_users")
  return (data ?? []).map((u) => ({
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    status: u.status,
    isSuperAdmin: u.is_super_admin,
    createdAt: u.created_at,
    emailConfirmedAt: u.email_confirmed_at,
    lastSignInAt: u.last_sign_in_at,
    lastSeenAt: u.last_seen_at,
    signInCount: u.sign_in_count,
  }))
}

/** Lecture paginée complète d'une requête (PostgREST limite à 1 000 lignes par appel). */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null }>,
  max = 20_000
): Promise<T[]> {
  const out: T[] = []
  const size = 1000
  for (let from = 0; from < max; from += size) {
    const { data } = await page(from, from + size - 1)
    if (!data?.length) break
    out.push(...data)
    if (data.length < size) break
  }
  return out
}
