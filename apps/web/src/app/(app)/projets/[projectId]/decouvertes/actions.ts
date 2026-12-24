"use server"

import { z } from "zod"

import { type ActionResult, fail } from "@/lib/action-result"
import { runAnalysis } from "@/lib/analysis"
import { addAnalysisToDashboard, addAnalysisToReport } from "@/lib/analysis-targets"
import { UUID_RE, editorContext, errorText } from "@/lib/indicators"

const inputSchema = z.object({
  kind: z.enum(["dashboard", "report"]),
  datasetId: z.string().regex(UUID_RE),
  plan: z.record(z.string(), z.unknown()),
  note: z.string().max(2000).nullish(),
  target: z.unknown(),
})

/** Ajoute une découverte à un tableau de bord ou à un rapport. Le plan est revalidé par le moteur. */
export async function addInsightAction(projectId: string, input: unknown): Promise<ActionResult<{ id: string; name: string }>> {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return fail("Cette découverte n'a pas pu être ajoutée. Rechargez la page.")
  const { kind, datasetId, plan, note, target } = parsed.data
  try {
    const { org, supabase } = await editorContext(projectId)
    const { data: dataset } = await supabase
      .from("datasets")
      .select("id")
      .eq("id", datasetId)
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
      .maybeSingle()
    if (!dataset) return fail("Ce jeu de données n'est pas disponible dans ce projet.")
    const run = await runAnalysis(datasetId, plan)
    if (!run.ok) return fail(run.error)
    const ctx = { orgId: org.id, supabase, projectId }
    const analysis = { plan: run.result.plan, datasetId, chart: run.result.chart, note }
    const activity = { action: `insight.added_to_${kind}` }
    const added = kind === "dashboard" ? await addAnalysisToDashboard(ctx, analysis, target, activity) : await addAnalysisToReport(ctx, analysis, target, activity)
    return { ok: true, data: added, message: `Ajouté ${kind === "dashboard" ? "au tableau de bord" : "au rapport"} « ${added.name} ».` }
  } catch (e) {
    return fail(errorText(e))
  }
}
