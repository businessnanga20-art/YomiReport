"use client"

import { createBrowserClient } from "@supabase/ssr"

import type { Database } from "./database.types"

let browserClient: ReturnType<typeof createBrowserClient<Database>> | undefined

/** Client Supabase côté navigateur (Realtime, lecture). Droits de l'utilisateur, RLS appliquée. */
export function createClient() {
  browserClient ??= createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  return browserClient
}
