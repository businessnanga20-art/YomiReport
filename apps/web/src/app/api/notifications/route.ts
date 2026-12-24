import { NextResponse } from "next/server"

import { getAppContext } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

const headers = { "Cache-Control": "no-store" }

/** Notifications récentes de la personne connectée, dans l'organisation courante. */
export async function GET() {
  const ctx = await getAppContext()
  if (!ctx?.org) return NextResponse.json({ error: "Session expirée." }, { status: 401, headers })
  const supabase = await createClient()
  const mine = () => supabase.from("notifications")
  const [{ data }, { count }] = await Promise.all([
    mine().select("id, kind, title, body, href, read_at, created_at").eq("organization_id", ctx.org.id).order("created_at", { ascending: false }).limit(30),
    mine().select("id", { count: "exact", head: true }).eq("organization_id", ctx.org.id).is("read_at", null),
  ])
  return NextResponse.json({ items: data ?? [], unread: count ?? 0 }, { headers })
}

/** Marque tout comme lu. */
export async function POST() {
  const ctx = await getAppContext()
  if (!ctx?.org) return NextResponse.json({ error: "Session expirée." }, { status: 401, headers })
  const supabase = await createClient()
  const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("organization_id", ctx.org.id).is("read_at", null)
  return NextResponse.json({ ok: !error }, { status: error ? 500 : 200, headers })
}
