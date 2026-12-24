import "server-only"

import { notFound } from "next/navigation"
import { cache } from "react"

import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

export type ProjectRow = {
  id: string
  name: string
  description: string | null
  domain: string
  archived: boolean
  visibility: string
  created_at: string
  updated_at: string
}

/** Projet de l'organisation courante (RLS + filtre explicite), sinon 404. */
export const getProject = cache(async (projectId: string) => {
  const ctx = await requireOrg()
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound()
  const supabase = await createClient()
  const { data } = await supabase
    .from("projects")
    .select("id, name, description, domain, archived, visibility, created_at, updated_at")
    .eq("id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!data) notFound()
  return { ...ctx, project: data as ProjectRow }
})
