import "server-only"

import { createClient } from "@supabase/supabase-js"

import type { Database } from "./database.types"

import { supabaseUrl } from "./env"

/**
 * Client « service_role » : contourne la RLS. Réservé au serveur, pour les
 * écritures techniques (traitements, compteurs, administration). À n'utiliser
 * qu'après avoir vérifié soi-même les droits de l'utilisateur.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY n'est pas configurée.")
  return createClient<Database>(supabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
