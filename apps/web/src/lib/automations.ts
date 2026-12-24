import "server-only"

import { z } from "zod"

import type { AutomationStep } from "@/components/automations/types"
import { UUID_RE } from "@/lib/indicators"
import { enqueueJob } from "@/lib/jobs"
import { type PlanLimits, currentPeriod, incrementUsage } from "@/lib/limits"
import { createAdminClient } from "@/lib/supabase/admin"

const id = z.string().regex(UUID_RE, "Complétez chaque étape avant d'enregistrer.")

/** Étapes connues du moteur (miroir de services/engine/app/jobs/automation_job.py). */
export const stepSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("refresh"), dataset_id: id }),
  z.strictObject({ type: z.literal("recipe"), dataset_id: id, recipe_id: id }),
  z.strictObject({ type: z.literal("alerts") }),
  z.strictObject({ type: z.literal("discoveries"), dataset_id: id }),
  z.strictObject({ type: z.literal("indicators") }),
  z.strictObject({ type: z.literal("report"), report_id: id }),
  z.strictObject({
    type: z.literal("question"),
    dataset_id: id,
    question: z.string().trim().min(3, "Écrivez la question à poser à l'assistant.").max(2000),
    agent_id: id.nullable().optional(),
    specialist_ids: z.array(id).max(4, "4 agents d'appui au maximum.").optional(),
  }),
  z.strictObject({ type: z.literal("notify"), to: z.enum(["equipe", "moi"]), connection_id: id.nullable().optional(), message: z.string().max(1000) }),
  z.strictObject({
    type: z.literal("export"),
    dataset_id: id,
    connection_id: id,
    table: z.string().regex(/^yomireport_[a-z0-9_]{1,40}$/, "Le nom de la table doit commencer par « yomireport_ », en minuscules, sans espace ni accent."),
  }),
])

export const automationSchema = z
  .object({
    id: z.string().regex(UUID_RE).nullable(),
    kind: z.enum(["tache", "flux"]),
    name: z.string().trim().min(1, "Donnez un nom à la tâche.").max(200),
    frequency: z.enum(["manuel", "jour", "semaine", "mois"]),
    run_day: z.number().int().min(1).max(31).nullable(),
    steps: z.array(stepSchema).min(1, "Ajoutez au moins une étape.").max(12, "12 étapes au maximum."),
  })
  .refine((v) => v.frequency !== "semaine" || (v.run_day !== null && v.run_day <= 7), "Choisissez un jour de la semaine.")
  .refine((v) => v.frequency !== "mois" || v.run_day !== null, "Choisissez un jour du mois.")

/** Une tâche hebdomadaire ou mensuelle est-elle prévue aujourd'hui ? (31 = dernier jour des mois courts) */
export function isDue(a: { frequency: string; run_day: number | null }, today: Date): boolean {
  if (a.frequency === "jour") return true
  if (a.frequency === "semaine") return a.run_day === (today.getUTCDay() || 7)
  if (a.frequency !== "mois" || !a.run_day) return false
  const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate()
  return today.getUTCDate() === Math.min(a.run_day, last)
}

/** Crée l'exécution puis la met dans la file. Droits et abonnement vérifiés par l'appelant. */
export async function launchAutomation(
  a: { id: string; organization_id: string; project_id: string; steps: unknown },
  trigger: "manuel" | "programme",
  userId: string | null,
  limits: PlanLimits
): Promise<{ jobId: string; runId: string }> {
  const admin = createAdminClient()
  const questions = Array.isArray(a.steps) ? (a.steps as AutomationStep[]).filter((s) => s.type === "question").length : 0
  let ai = questions > 0
  if (ai && limits.ai_questions_per_month != null) {
    const { data } = await admin.from("usage_counters").select("ai_questions").eq("organization_id", a.organization_id).eq("period", currentPeriod()).maybeSingle()
    ai = (data?.ai_questions ?? 0) + questions <= limits.ai_questions_per_month
  }
  const { data: run, error } = await admin
    .from("automation_runs")
    .insert({ organization_id: a.organization_id, project_id: a.project_id, automation_id: a.id, trigger })
    .select("id")
    .single()
  if (error) throw new Error(error.message)
  const jobId = await enqueueJob(
    a.organization_id,
    "automation_run",
    { automation_id: a.id, run_id: run.id, project_id: a.project_id, max_rows: limits.max_rows_per_file ?? null, branding: Boolean(limits.custom_logo), ai },
    userId
  )
  if (ai) await incrementUsage(a.organization_id, { ai_questions: questions })
  return { jobId, runId: run.id }
}

