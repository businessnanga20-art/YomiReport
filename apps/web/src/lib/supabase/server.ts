import "server-only"

import { createServerClient } from "@supabase/ssr"

import type { Database } from "./database.types"
import { io } from "next/cache"
import { cookies } from "next/headers"

import { supabaseAnonKey, supabaseUrl } from "./env"

/**
 * Client Supabase pour les composants serveur, actions et routes.
 * Il agit avec les droits de l'utilisateur connecté : la RLS s'applique.
 * Toujours créer un nouveau client par requête.
 */
export async function createClient() {
  const cookieStore = await cookies()
  // Le client lit l'heure (expiration du jeton) : rendu à la demande uniquement.
  await io()

  return createServerClient<Database>(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options)
          }
        } catch {
          // Appelé depuis un composant serveur : le proxy rafraîchit la session.
        }
      },
    },
  })
}
