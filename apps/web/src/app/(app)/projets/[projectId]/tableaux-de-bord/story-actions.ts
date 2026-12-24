"use server"

import { revalidatePath } from "next/cache"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { type DashboardStory, storySchema } from "@/lib/dashboard-story"
import { draftStory } from "@/lib/dashboard-story-server"
import { dashboardContext, parseSettings } from "@/lib/dashboards"
import { errorText } from "@/lib/indicators"
import type { Json } from "@/lib/supabase/database.types"

type J = NonNullable<Json>
type Ctx = Awaited<ReturnType<typeof dashboardContext>>

async function store({ supabase, dashboard, org }: Ctx, story: DashboardStory) {
  const { error } = await supabase
    .from("dashboards")
    .update({ layout: { story } as unknown as J })
    .eq("id", dashboard.id)
    .eq("organization_id", org.id)
  if (error) throw new Error(translateError(error.message))
  revalidatePath(`/projets/${dashboard.project_id}/tableaux-de-bord/${dashboard.id}`)
}

/** Rédige (ou réécrit) la présentation à partir de l'état actuel des données. */
export async function draftStoryAction(dashboardId: string): Promise<ActionResult<DashboardStory>> {
  try {
    const ctx = await dashboardContext(dashboardId, { write: true })
    let datasetId = parseSettings(ctx.dashboard.filters).dataset_id ?? null
    if (!datasetId) {
      const { data } = await ctx.supabase.from("dashboard_widgets").select("config").eq("dashboard_id", ctx.dashboard.id).limit(1).maybeSingle()
      datasetId = (data?.config as { dataset_id?: string } | null)?.dataset_id ?? null
    }
    if (!datasetId) return fail("Ajoutez d'abord un élément au tableau de bord : la présentation s'appuie sur son jeu de données.")
    const story = await draftStory(ctx.org, ctx.dashboard.project_id, datasetId)
    await store(ctx, story)
    return { ok: true, data: story, message: "Présentation rédigée. Relisez-la : vous pouvez tout modifier." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function saveStoryAction(dashboardId: string, input: DashboardStory): Promise<ActionResult> {
  const parsed = storySchema.safeParse(input)
  if (!parsed.success) return fail("Un des textes est trop long ou un point n'a pas de titre.")
  try {
    await store(await dashboardContext(dashboardId, { write: true }), parsed.data)
    return { ok: true, message: "Présentation enregistrée." }
  } catch (e) {
    return fail(errorText(e))
  }
}
