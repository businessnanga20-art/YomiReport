"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionResult, fail, translateError } from "@/lib/action-result"
import { requireOrg } from "@/lib/auth"
import { EngineError, engineFetch } from "@/lib/engine"
import { enqueueJob } from "@/lib/jobs"
import { checkWritable } from "@/lib/limits"
import { type OperationInfo, type PreviewResult, ROLE_VALUES, type Step, cleanStep } from "@/lib/quality"
import { ancestry, appliedChain, getOperations, withServerParams } from "@/lib/quality-server"
import type { Json } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"
import { DOMAINS } from "@/lib/validation"

const uuid = z.string().uuid()
const stepSchema = z.object({
  op: z.string().regex(/^[a-z_]+$/).max(60),
  params: z.record(z.string(), z.unknown()).default({}),
})
const stepsSchema = z.array(stepSchema).min(1, "Aucune étape à appliquer.").max(300)

function errorMessage(e: unknown): string {
  if (e instanceof EngineError) return e.message
  if (e instanceof Error && /[éèàçù]|\.$/.test(e.message)) return e.message
  return translateError(e instanceof Error ? e.message : null)
}

/** Droits d'édition (analyste / administrateur), abonnement actif, projet non archivé. */
async function editorContext(projectId: string, { write = true }: { write?: boolean } = {}) {
  if (!uuid.safeParse(projectId).success) throw new Error("Projet introuvable.")
  const ctx = await requireOrg()
  if (ctx.role === "viewer") throw new Error("Action réservée aux analystes et administrateurs.")
  const supabase = await createClient()
  const { data: project } = await supabase
    .from("projects")
    .select("id, archived")
    .eq("id", projectId)
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!project) throw new Error("Projet introuvable.")
  if (write) {
    const writable = await checkWritable(ctx.org.id)
    if (!writable.ok) throw new Error(writable.message)
    if (project.archived) throw new Error("Ce projet est archivé : restaurez-le pour le modifier.")
  }
  return { ...ctx, supabase, project }
}

async function datasetContext(datasetId: string, opts: { write?: boolean } = {}) {
  if (!uuid.safeParse(datasetId).success) throw new Error("Jeu de données introuvable.")
  const base = await requireOrg()
  const supabase = await createClient()
  const { data: dataset } = await supabase
    .from("datasets")
    .select("id, project_id, name, status, current_version_id, source_file_name, sheet_name")
    .eq("id", datasetId)
    .eq("organization_id", base.org.id)
    .maybeSingle()
  if (!dataset) throw new Error("Jeu de données introuvable.")
  const ctx = await editorContext(dataset.project_id, opts)
  return { ...ctx, dataset }
}

async function currentVersion(supabase: Awaited<ReturnType<typeof createClient>>, versionId: string | null) {
  if (!versionId) throw new Error("Ce jeu de données n'a pas encore de version exploitable.")
  const { data } = await supabase
    .from("dataset_versions")
    .select("id, storage_path, version_number")
    .eq("id", versionId)
    .maybeSingle()
  if (!data?.storage_path) throw new Error("La version courante est introuvable.")
  return data
}

function refresh(projectId: string) {
  revalidatePath(`/projets/${projectId}`, "layout")
}

async function hasActiveJob(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, datasetId: string) {
  const { data } = await supabase
    .from("jobs")
    .select("id")
    .eq("organization_id", orgId)
    .eq("payload->>dataset_id", datasetId)
    .eq("type", "transform")
    .in("status", ["en_attente", "en_cours"])
    .limit(1)
  return (data ?? []).length > 0
}

// ---------------------------------------------------------------------------
// Catalogue et aperçu
// ---------------------------------------------------------------------------

/** Catalogue des opérations de correction (libellés français, schémas des paramètres). */
export async function getOperationsAction(): Promise<ActionResult<OperationInfo[]>> {
  try {
    const ctx = await requireOrg()
    if (ctx.role === "viewer") return fail("Action réservée aux analystes et administrateurs.")
    const ops = await getOperations()
    return { ok: true, data: ops }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** Aperçu avant / après d'une étape sur un échantillon de la version courante. */
export async function previewStepAction(datasetId: string, step: unknown): Promise<ActionResult<PreviewResult>> {
  const parsed = stepSchema.safeParse(step)
  if (!parsed.success) return fail("Étape de correction invalide.")
  try {
    const { org, supabase, dataset } = await datasetContext(datasetId, { write: false })
    const version = await currentVersion(supabase, dataset.current_version_id)
    const result = await engineFetch<PreviewResult>("/transform/preview", {
      organization_id: org.id,
      storage_path: version.storage_path,
      step: withServerParams(cleanStep(parsed.data), org.id),
      sample_size: 20,
    })
    if (result.step?.op === "hash_column") result.step = cleanStep({ op: "hash_column", params: { ...result.step.params, salt: undefined } })
    return { ok: true, data: result }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

/** Relance l'audit de la version courante. */
export async function rerunAuditAction(datasetId: string): Promise<ActionResult<{ jobId: string }>> {
  try {
    const { org, user, supabase, dataset } = await datasetContext(datasetId)
    if (!dataset.current_version_id) return fail("Ce jeu de données n'a pas encore de version exploitable.")
    const { data: running } = await supabase
      .from("jobs")
      .select("id")
      .eq("organization_id", org.id)
      .eq("payload->>dataset_id", datasetId)
      .in("type", ["audit", "transform"])
      .in("status", ["en_attente", "en_cours"])
      .limit(1)
    if (running?.length) return fail("Un traitement est déjà en cours sur ce jeu de données. Patientez quelques instants.")
    const jobId = await enqueueJob(org.id, "audit", { dataset_id: datasetId, version_id: dataset.current_version_id }, user.id)
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "audit.requested",
      entity_name: "datasets",
      target_id: datasetId,
    })
    refresh(dataset.project_id)
    return { ok: true, data: { jobId } }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** Ignore ou rouvre une anomalie. */
export async function setAnomalyStatusAction(anomalyId: string, status: "ouverte" | "ignoree"): Promise<ActionResult> {
  if (!uuid.safeParse(anomalyId).success || !["ouverte", "ignoree"].includes(status)) return fail("Anomalie introuvable.")
  try {
    const base = await requireOrg()
    const supabase = await createClient()
    const { data: anomaly } = await supabase
      .from("anomalies")
      .select("id, code, audit_id")
      .eq("id", anomalyId)
      .eq("organization_id", base.org.id)
      .maybeSingle()
    if (!anomaly) return fail("Anomalie introuvable.")
    const { data: audit } = await supabase.from("audits").select("dataset_version_id").eq("id", anomaly.audit_id).maybeSingle()
    const { data: version } = audit
      ? await supabase.from("dataset_versions").select("dataset_id").eq("id", audit.dataset_version_id).maybeSingle()
      : { data: null }
    const { data: ds } = version
      ? await supabase.from("datasets").select("project_id").eq("id", version.dataset_id).maybeSingle()
      : { data: null }
    const projectId = ds?.project_id
    if (!projectId) return fail("Anomalie introuvable.")
    const { org } = await editorContext(projectId)
    const { error } = await supabase.from("anomalies").update({ status }).eq("id", anomalyId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: status === "ignoree" ? "anomaly.ignored" : "anomaly.reopened",
      entity_name: "anomalies",
      target_id: anomalyId,
      extra: { code: anomaly.code },
    })
    refresh(projectId)
    return { ok: true }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

const rolesSchema = z.object({
  domain: z.enum(DOMAINS.map((d) => d.value) as [string, ...string[]]).nullable(),
  columns: z
    .array(
      z.object({
        id: uuid,
        role: z.enum(ROLE_VALUES),
        sensitive: z.boolean(),
      })
    )
    .max(2000),
})

/** Confirme les rôles sémantiques (et le caractère sensible) des colonnes de la version courante. */
export async function saveColumnRolesAction(datasetId: string, input: unknown): Promise<ActionResult> {
  const parsed = rolesSchema.safeParse(input)
  if (!parsed.success) return fail("Rôles invalides : rechargez la page puis réessayez.")
  try {
    const { org, supabase, dataset } = await datasetContext(datasetId)
    if (!dataset.current_version_id) return fail("Ce jeu de données n'a pas encore de version exploitable.")
    for (const col of parsed.data.columns) {
      const { error } = await supabase
        .from("columns")
        .update({ semantic_role: col.role, is_sensitive: col.sensitive, role_confirmed: true })
        .eq("id", col.id)
        .eq("dataset_version_id", dataset.current_version_id)
        .eq("organization_id", org.id)
      if (error) return fail(translateError(error.message))
    }
    if (parsed.data.domain) {
      await supabase.from("datasets").update({ domain: parsed.data.domain }).eq("id", datasetId).eq("organization_id", org.id)
    }
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "columns.roles_confirmed",
      entity_name: "datasets",
      target_id: datasetId,
      extra: { columns: parsed.data.columns.length },
    })
    refresh(dataset.project_id)
    return { ok: true, message: "Rôles confirmés." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------------------------------------------------------------------------
// Règles personnalisées (section 5.6, format LOG-06 du moteur)
// ---------------------------------------------------------------------------

const col = z.string().trim().min(1, "Choisissez une colonne.").max(300)
const severity = z.enum(["bloquante", "importante", "mineure"])
const definitionSchema = z.discriminatedUnion("type", [
  z
    .object({ type: z.literal("range"), column: col, min: z.number().nullable(), max: z.number().nullable(), severity })
    .refine((d) => d.min !== null || d.max !== null, { message: "Indiquez au moins une borne.", path: ["min"] })
    .refine((d) => d.min === null || d.max === null || d.min <= d.max, { message: "Le minimum dépasse le maximum.", path: ["max"] }),
  z.object({
    type: z.literal("implies"),
    if: z.object({ column: col, equals: z.string().trim().min(1, "Indiquez une valeur.").max(200) }),
    then: z.object({ column: col, equals: z.string().trim().min(1, "Indiquez une valeur.").max(200) }),
    severity,
  }),
  z.object({
    type: z.literal("equation"),
    target: col,
    left: col,
    op: z.enum(["*", "+", "-", "/"]),
    right: col,
    tolerance: z.number().min(0).max(1000).default(0.01),
    severity,
  }),
  z
    .object({ type: z.literal("pattern"), column: col, regex: z.string().min(1, "Indiquez un motif.").max(300), severity })
    .refine(
      (d) => {
        try {
          new RegExp(d.regex)
          return true
        } catch {
          return false
        }
      },
      { message: "Ce motif n'est pas valide.", path: ["regex"] }
    ),
  z.object({ type: z.literal("compare"), left: col, op: z.enum([">", ">=", "<", "<=", "=", "!="]), right: col, severity }),
])

const ruleSchema = z.object({
  id: uuid.nullable().optional(),
  name: z.string().trim().min(1, "Donnez un nom à la règle.").max(200, "Nom trop long (200 caractères maximum)."),
  active: z.boolean().default(true),
  definition: definitionSchema,
})

export async function saveCustomRuleAction(projectId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = ruleSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Règle invalide.")
  try {
    const { org, supabase } = await editorContext(projectId)
    const { id, name, active, definition } = parsed.data
    const row = { name, active, definition: definition as unknown as NonNullable<Json> }
    const query = id
      ? supabase.from("custom_rules").update(row).eq("id", id).eq("project_id", projectId).eq("organization_id", org.id)
      : supabase.from("custom_rules").insert({ ...row, organization_id: org.id, project_id: projectId })
    const { data, error } = await query.select("id").single()
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: id ? "custom_rule.updated" : "custom_rule.created",
      entity_name: "custom_rules",
      target_id: data.id,
    })
    refresh(projectId)
    return { ok: true, data: { id: data.id }, message: "Règle enregistrée : elle sera appliquée au prochain audit." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

export async function toggleCustomRuleAction(projectId: string, ruleId: string, active: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(ruleId).success) return fail("Règle introuvable.")
  try {
    const { org, supabase } = await editorContext(projectId)
    const { error } = await supabase
      .from("custom_rules")
      .update({ active })
      .eq("id", ruleId)
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    refresh(projectId)
    return { ok: true }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

export async function deleteCustomRuleAction(projectId: string, ruleId: string): Promise<ActionResult> {
  if (!uuid.safeParse(ruleId).success) return fail("Règle introuvable.")
  try {
    const { org, supabase } = await editorContext(projectId)
    const { error } = await supabase
      .from("custom_rules")
      .delete()
      .eq("id", ruleId)
      .eq("project_id", projectId)
      .eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "custom_rule.deleted",
      entity_name: "custom_rules",
      target_id: ruleId,
    })
    refresh(projectId)
    return { ok: true }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------------------------------------------------------------------------
// Application des corrections
// ---------------------------------------------------------------------------

type ValidateResponse = {
  steps: ({ index: number; ok: true; step: Step; description: string; safe: boolean } | { index: number; ok: false; error: string })[]
}

/**
 * Applique des étapes à la version courante : validation par le moteur,
 * puis traitement en file (nouvelle version, historique, audit relancé).
 */
export async function applyStepsAction(
  datasetId: string,
  input: { versionId: string; steps: unknown; anomalyIds?: string[]; note?: string | null }
): Promise<ActionResult<{ jobId: string }>> {
  const steps = stepsSchema.safeParse(input.steps)
  if (!steps.success) return fail(steps.error.issues[0]?.message ?? "Étapes invalides.")
  const anomalyIds = z.array(uuid).max(500).safeParse(input.anomalyIds ?? [])
  if (!anomalyIds.success || !uuid.safeParse(input.versionId).success) return fail("Requête invalide.")
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 300) || null : null
  try {
    const { org, user, supabase, dataset } = await datasetContext(datasetId)
    if (dataset.current_version_id !== input.versionId) {
      return fail("Les données ont changé entre-temps : rechargez la page puis réessayez.")
    }
    if (await hasActiveJob(supabase, org.id, datasetId)) {
      return fail("Une correction est déjà en cours sur ce jeu de données. Patientez jusqu'à la fin du traitement.")
    }
    const prepared = steps.data.map((s) => withServerParams(cleanStep(s), org.id))
    const check = await engineFetch<ValidateResponse>("/transform/validate", { steps: prepared })
    const invalid = check.steps.find((s) => !s.ok)
    if (invalid && !invalid.ok) {
      return fail(prepared.length > 1 ? `Étape ${invalid.index + 1} : ${invalid.error}` : invalid.error)
    }
    const normalized = check.steps.map((s) => (s.ok ? s.step : null)).filter((s): s is Step => s !== null)
    const jobId = await enqueueJob(
      org.id,
      "transform",
      {
        dataset_id: datasetId,
        from_version_id: input.versionId,
        steps: normalized,
        note,
        anomaly_ids: anomalyIds.data,
      },
      user.id
    )
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "transform.requested",
      entity_name: "datasets",
      target_id: datasetId,
      extra: { steps: normalized.map((s) => s.op) },
    })
    refresh(dataset.project_id)
    return { ok: true, data: { jobId } }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** Remet en « ouverte » les anomalies marquées corrigées du dernier audit d'une version (après annulation). */
async function reopenFixedAnomalies(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, versionId: string) {
  const { data: audit } = await supabase
    .from("audits")
    .select("id")
    .eq("dataset_version_id", versionId)
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (audit) {
    await supabase.from("anomalies").update({ status: "ouverte" }).eq("audit_id", audit.id).eq("status", "corrigee").eq("organization_id", orgId)
  }
}

/** Positionne la version courante et met à jour l'historique (étapes annulées / rétablies). */
async function switchVersion(datasetId: string, targetVersionId: string, action: "transform.undone" | "version.restored") {
  const { org, supabase, dataset } = await datasetContext(datasetId)
  if (await hasActiveJob(supabase, org.id, datasetId)) {
    throw new Error("Une correction est en cours sur ce jeu de données. Patientez jusqu'à la fin du traitement.")
  }
  const { data: versions } = await supabase
    .from("dataset_versions")
    .select("id, parent_version_id, row_count, column_count, quality_score, version_number")
    .eq("dataset_id", datasetId)
    .eq("organization_id", org.id)
  const target = (versions ?? []).find((v) => v.id === targetVersionId)
  if (!target) throw new Error("Version introuvable.")
  const keep = ancestry(versions ?? [], targetVersionId)

  const { error } = await supabase
    .from("datasets")
    .update({
      current_version_id: target.id,
      row_count: target.row_count,
      column_count: target.column_count,
      quality_score: target.quality_score,
    })
    .eq("id", datasetId)
    .eq("organization_id", org.id)
  if (error) throw new Error(translateError(error.message))

  const { data: steps } = await supabase
    .from("transform_steps")
    .select("id, to_version_id, undone")
    .eq("dataset_id", datasetId)
    .eq("organization_id", org.id)
  const toUndo = (steps ?? []).filter((s) => !s.undone && !keep.includes(s.to_version_id ?? "")).map((s) => s.id)
  const toRedo = (steps ?? []).filter((s) => s.undone && keep.includes(s.to_version_id ?? "")).map((s) => s.id)
  if (toUndo.length) await supabase.from("transform_steps").update({ undone: true }).in("id", toUndo)
  if (toRedo.length) await supabase.from("transform_steps").update({ undone: false }).in("id", toRedo)
  if (toUndo.length) await reopenFixedAnomalies(supabase, org.id, target.id)

  await supabase.rpc("log_activity", {
    org_id: org.id,
    action_name: action,
    entity_name: "datasets",
    target_id: datasetId,
    extra: { version: target.version_number },
  })
  refresh(dataset.project_id)
  return target
}

/** Annule la dernière série de corrections (retour à la version précédente). */
export async function undoLastStepAction(datasetId: string): Promise<ActionResult> {
  try {
    const { supabase, dataset, org } = await datasetContext(datasetId)
    const { data: last } = await supabase
      .from("transform_steps")
      .select("from_version_id")
      .eq("dataset_id", datasetId)
      .eq("organization_id", org.id)
      .eq("to_version_id", dataset.current_version_id ?? "")
      .eq("undone", false)
      .limit(1)
      .maybeSingle()
    if (!last?.from_version_id) return fail("Aucune correction à annuler sur la version courante.")
    const target = await switchVersion(datasetId, last.from_version_id, "transform.undone")
    return { ok: true, message: `Correction annulée : retour à la version ${target.version_number}.` }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** Restaure n'importe quelle version comme version courante. */
export async function restoreVersionAction(datasetId: string, versionId: string): Promise<ActionResult> {
  if (!uuid.safeParse(versionId).success) return fail("Version introuvable.")
  try {
    const target = await switchVersion(datasetId, versionId, "version.restored")
    return { ok: true, message: `Version ${target.version_number} restaurée.` }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------------------------------------------------------------------------
// Recettes (section 6.5)
// ---------------------------------------------------------------------------


const recipeNameSchema = z.string().trim().min(1, "Donnez un nom à la recette.").max(200, "Nom trop long (200 caractères maximum).")

export async function saveRecipeAction(datasetId: string, name: string): Promise<ActionResult<{ id: string }>> {
  const parsed = recipeNameSchema.safeParse(name)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Nom invalide.")
  try {
    const { org, supabase, dataset } = await datasetContext(datasetId)
    const steps = await appliedChain(supabase, org.id, datasetId, dataset.current_version_id)
    if (!steps.length) return fail("Aucune correction n'a encore été appliquée à ce jeu de données.")
    const { data, error } = await supabase
      .from("recipes")
      .insert({ organization_id: org.id, project_id: dataset.project_id, name: parsed.data, steps: steps as unknown as NonNullable<Json> })
      .select("id")
      .single()
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "recipe.created",
      entity_name: "recipes",
      target_id: data.id,
      extra: { steps: steps.length },
    })
    refresh(dataset.project_id)
    return { ok: true, data: { id: data.id }, message: `Recette « ${parsed.data} » enregistrée (${steps.length} étape${steps.length > 1 ? "s" : ""}).` }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

export async function deleteRecipeAction(projectId: string, recipeId: string): Promise<ActionResult> {
  if (!uuid.safeParse(recipeId).success) return fail("Recette introuvable.")
  try {
    const { org, supabase } = await editorContext(projectId)
    const { error } = await supabase.from("recipes").delete().eq("id", recipeId).eq("project_id", projectId).eq("organization_id", org.id)
    if (error) return fail(translateError(error.message))
    await supabase.rpc("log_activity", { org_id: org.id, action_name: "recipe.deleted", entity_name: "recipes", target_id: recipeId })
    refresh(projectId)
    return { ok: true }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** Rejoue une recette du projet sur un jeu de données (rapport des étapes non applicables). */
export async function replayRecipeAction(recipeId: string, datasetId: string): Promise<ActionResult<{ jobId: string }>> {
  if (!uuid.safeParse(recipeId).success) return fail("Recette introuvable.")
  try {
    const { org, user, supabase, dataset } = await datasetContext(datasetId)
    const { data: recipe } = await supabase
      .from("recipes")
      .select("id, name, steps")
      .eq("id", recipeId)
      .eq("project_id", dataset.project_id)
      .eq("organization_id", org.id)
      .maybeSingle()
    if (!recipe) return fail("Recette introuvable.")
    if (!dataset.current_version_id) return fail("Ce jeu de données n'a pas encore de version exploitable.")
    if (await hasActiveJob(supabase, org.id, datasetId)) {
      return fail("Une correction est déjà en cours sur ce jeu de données. Patientez jusqu'à la fin du traitement.")
    }
    const steps = stepsSchema.safeParse(recipe.steps)
    if (!steps.success) return fail("Cette recette ne contient aucune étape exploitable.")
    const jobId = await enqueueJob(
      org.id,
      "transform",
      {
        dataset_id: datasetId,
        from_version_id: dataset.current_version_id,
        steps: steps.data.map((s) => withServerParams(cleanStep(s), org.id)),
        note: `Recette « ${recipe.name} »`,
      },
      user.id
    )
    await supabase.rpc("log_activity", {
      org_id: org.id,
      action_name: "recipe.replayed",
      entity_name: "recipes",
      target_id: recipe.id,
      extra: { dataset_id: datasetId },
    })
    refresh(dataset.project_id)
    return { ok: true, data: { jobId } }
  } catch (e) {
    return fail(errorMessage(e))
  }
}
