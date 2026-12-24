"use server"

import { revalidatePath } from "next/cache"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { automationSchema, launchAutomation } from "@/lib/automations"
import { UUID_RE, editorContext, errorText } from "@/lib/indicators"
import { getPlanState } from "@/lib/limits"

export async function saveAutomationAction(projectId: string, input: unknown): Promise<ActionResult> {
  const parsed = automationSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Cette tâche est incomplète.")
  const { id, kind, name, frequency, run_day, steps } = parsed.data
  try {
    const { org, supabase } = await editorContext(projectId)
    // Chaque élément cité doit être visible et appartenir à ce projet (ou à l'organisation).
    const wanted = { datasets: new Set<string>(), recipes: new Set<string>(), reports: new Set<string>(), agents: new Set<string>(), connections: new Set<string>() }
    for (const s of steps) {
      if ("dataset_id" in s) wanted.datasets.add(s.dataset_id)
      if ("recipe_id" in s) wanted.recipes.add(s.recipe_id)
      if ("report_id" in s) wanted.reports.add(s.report_id)
      if (s.type === "question") for (const a of [s.agent_id, ...(s.specialist_ids ?? [])]) if (a) wanted.agents.add(a)
      if ("connection_id" in s && s.connection_id) wanted.connections.add(s.connection_id)
    }
    const found = await Promise.all([
      supabase.from("datasets").select("id").in("id", [...wanted.datasets]).eq("project_id", projectId).eq("organization_id", org.id),
      supabase.from("recipes").select("id").in("id", [...wanted.recipes]).eq("project_id", projectId).eq("organization_id", org.id),
      supabase.from("reports").select("id").in("id", [...wanted.reports]).eq("project_id", projectId).eq("organization_id", org.id),
      supabase.from("agents").select("id").in("id", [...wanted.agents]).eq("organization_id", org.id),
      supabase.from("connections").select("id").in("id", [...wanted.connections]).eq("organization_id", org.id),
    ])
    if (Object.values(wanted).some((ids, i) => ids.size !== (found[i].data ?? []).length)) return fail("Un élément choisi n'existe plus : rouvrez la tâche et vérifiez ses étapes.")

    const values = { name, frequency, run_day: frequency === "semaine" || frequency === "mois" ? run_day : null, steps }
    const { data, error } = id
      ? await supabase.from("automations").update(values).eq("id", id).eq("project_id", projectId).eq("organization_id", org.id).select("id")
      : await supabase.from("automations").insert({ ...values, kind, organization_id: org.id, project_id: projectId }).select("id")
    if (error) return fail(translateError(error.message))
    if (!data.length) return fail("Tâche introuvable.")
    await supabase.rpc("log_activity", { org_id: org.id, action_name: id ? "automation.updated" : "automation.created", entity_name: "automations", target_id: data[0].id })
    revalidatePath(`/projets/${projectId}/taches`)
    return { ok: true, message: "Tâche enregistrée." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function runAutomationAction(projectId: string, id: string): Promise<ActionResult<{ jobId: string }>> {
  if (!UUID_RE.test(id)) return fail("Tâche introuvable.")
  try {
    const { org, user, supabase } = await editorContext(projectId)
    const { data } = await supabase.from("automations").select("id, organization_id, project_id, steps").eq("id", id).eq("project_id", projectId).eq("organization_id", org.id).maybeSingle()
    if (!data) return fail("Tâche introuvable.")
    const { data: running } = await supabase.from("automation_runs").select("id").eq("automation_id", id).in("status", ["en_attente", "en_cours"]).limit(1)
    if (running?.length) return fail("Cette tâche est déjà en cours.")
    const { jobId } = await launchAutomation(data, "manuel", user.id, (await getPlanState(org.id)).limits)
    revalidatePath(`/projets/${projectId}/taches`)
    return { ok: true, data: { jobId } }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function setAutomationActiveAction(projectId: string, id: string, active: boolean): Promise<ActionResult> {
  if (!UUID_RE.test(id)) return fail("Tâche introuvable.")
  try {
    const { org, supabase } = await editorContext(projectId)
    const { error } = await supabase.from("automations").update({ active: Boolean(active) }).eq("id", id).eq("project_id", projectId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    revalidatePath(`/projets/${projectId}/taches`)
    return { ok: true, message: active ? "Tâche réactivée." : "Tâche suspendue." }
  } catch (e) {
    return fail(errorText(e))
  }
}

export async function deleteAutomationAction(projectId: string, id: string): Promise<ActionResult> {
  if (!UUID_RE.test(id)) return fail("Tâche introuvable.")
  try {
    const { org, supabase } = await editorContext(projectId)
    const { error } = await supabase.from("automations").delete().eq("id", id).eq("project_id", projectId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "automation.deleted", entity_name: "automations", target_id: id })
    revalidatePath(`/projets/${projectId}/taches`)
    return { ok: true, message: "Tâche supprimée." }
  } catch (e) {
    return fail(errorText(e))
  }
}
