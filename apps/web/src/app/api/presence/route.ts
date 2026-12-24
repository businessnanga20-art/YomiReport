import { NextResponse } from "next/server"

import { readerContext } from "@/lib/indicators"
import { projectPeople } from "@/lib/project-people"

/** Signale ma présence sur un projet et renvoie les autres personnes vues depuis deux minutes. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { projectId?: unknown } | null
  const projectId = typeof body?.projectId === "string" ? body.projectId : ""
  let ctx
  try {
    ctx = await readerContext(projectId)
  } catch {
    return NextResponse.json({ people: [] }, { status: 404 })
  }
  const { org, user, supabase } = ctx
  await supabase
    .from("project_presence")
    .upsert({ project_id: projectId, organization_id: org.id, seen_at: new Date().toISOString() }, { onConflict: "project_id,user_id" })
  const { data } = await supabase
    .from("project_presence")
    .select("user_id")
    .eq("project_id", projectId)
    .neq("user_id", user.id)
    .gte("seen_at", new Date(Date.now() - 120_000).toISOString())
  const here = new Set((data ?? []).map((p) => p.user_id))
  const people = here.size ? (await projectPeople(org.id, projectId)).filter((p) => here.has(p.id)) : []
  return NextResponse.json({ people }, { headers: { "Cache-Control": "no-store" } })
}
