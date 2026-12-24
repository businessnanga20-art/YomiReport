import "server-only"

import type { ShareLinkView, ShareTarget } from "@/components/share/types"
import { isExpired } from "@/lib/share"
import { createClient } from "@/lib/supabase/server"

export const LINK_COLUMNS = "id, token, expires_at, password_hash, revoked, created_at, embed, embed_sites, embed_theme"

type Row = {
  id: string
  token: string
  expires_at: string | null
  password_hash: string | null
  revoked: boolean
  created_at: string
  embed: boolean
  embed_sites: string[]
  embed_theme: string
}

/** Vue sans l'empreinte du mot de passe : elle ne quitte jamais le serveur. */
export function toLinkView(l: Row): ShareLinkView {
  return {
    id: l.id,
    token: l.token,
    expires_at: l.expires_at,
    has_password: Boolean(l.password_hash),
    revoked: l.revoked,
    expired: isExpired(l.expires_at),
    created_at: l.created_at,
    embed: l.embed,
    embed_sites: l.embed_sites,
    embed_theme: l.embed_theme === "sombre" ? "sombre" : "clair",
  }
}

/** Liens d'un élément, lus avec les droits de l'utilisateur (RLS). */
export async function loadShareLinks(type: ShareTarget["type"], targetId: string): Promise<ShareLinkView[]> {
  const supabase = await createClient()
  const { data } = await supabase.from("share_links").select(LINK_COLUMNS).eq("target_type", type).eq("target_id", targetId).order("created_at", { ascending: false })
  return (data ?? []).map(toLinkView)
}
