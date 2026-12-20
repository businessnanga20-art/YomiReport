import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import {
  AlertCircleIcon,
  ArrowRightIcon,
  FolderOpenIcon,
  HelpCircleIcon,
  LockIcon,
  MessageSquareTextIcon,
  SparklesIcon,
  WandSparklesIcon,
} from "lucide-react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { EXAMPLES } from "@/components/assistant/types"
import { buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { MISSION_COLUMNS, getAiQuota, toMissionView } from "@/lib/assistant"
import { requireOrg } from "@/lib/auth"
import { formatNumber, formatRelative } from "@/lib/format"
import { canEdit } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"
import { domainLabel } from "@/lib/validation"

export const metadata: Metadata = { title: "Assistant" }

async function AssistantHome() {
  const { org, role } = await requireOrg()
  if (!canEdit(role)) {
    return (
      <EmptyState
        icon={LockIcon}
        title="Assistant réservé aux analystes"
        description="L'assistant interroge les données détaillées des projets : il est accessible aux analystes et aux administrateurs de l'organisation."
      />
    )
  }

  const supabase = await createClient()
  const [{ data: projects }, { data: datasets }, { data: missionRows }, quota] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, domain")
      .eq("organization_id", org.id)
      .eq("archived", false)
      .order("updated_at", { ascending: false }),
    supabase.from("datasets").select("project_id").eq("organization_id", org.id).not("current_version_id", "is", null),
    supabase.from("missions").select(MISSION_COLUMNS).eq("organization_id", org.id).order("created_at", { ascending: false }).limit(15),
    getAiQuota(org.id),
  ])

  const counts = new Map<string, number>()
  for (const d of datasets ?? []) counts.set(d.project_id, (counts.get(d.project_id) ?? 0) + 1)
  const names = new Map((projects ?? []).map((p) => [p.id, p.name]))
  const recent = (missionRows ?? []).map(toMissionView)
  const remaining = quota.limit === null ? null : Math.max(0, quota.limit - quota.used)

  return (
    <div className="space-y-8">
      <PageHeader
        title="Assistant"
        description="Posez une question ou décrivez une mission : l'assistant analyse vos données et vous répond avec des chiffres vérifiables."
        actions={
          <span className="self-center text-sm text-muted-foreground">
            {remaining === null
              ? `${formatNumber(quota.used)} question${quota.used > 1 ? "s" : ""} ce mois-ci`
              : `${formatNumber(remaining)} question${remaining > 1 ? "s" : ""} restante${remaining > 1 ? "s" : ""} ce mois-ci`}
          </span>
        }
      />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight">Choisissez un projet</h2>
        {!projects?.length ? (
          <EmptyState
            icon={FolderOpenIcon}
            title="Aucun projet"
            description="Créez un projet et importez un fichier : l'assistant pourra ensuite répondre à vos questions."
            action={
              <Link href="/projets?nouveau=1" className={cn(buttonVariants(), "h-9")}>
                Créer un projet
              </Link>
            }
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => {
              const n = counts.get(p.id) ?? 0
              return (
                <li key={p.id}>
                  <Link
                    href={n ? `/projets/${p.id}/assistant` : `/projets/${p.id}`}
                    className="group flex h-full flex-col justify-between gap-3 rounded-xl border bg-card p-4 shadow-soft transition-colors hover:border-primary/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{p.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {domainLabel(p.domain)} · {n ? `${n} jeu${n > 1 ? "x" : ""} de données` : "aucune donnée importée"}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-sm text-primary">
                      {n ? "Ouvrir l'assistant" : "Importer des données"}
                      <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-tight">Missions récentes</h2>
        {recent.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card/50 p-6">
            <p className="flex items-center gap-2 text-sm font-medium">
              <SparklesIcon className="size-4 text-brand-accent" aria-hidden />
              Exemples de questions
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <li key={ex} className="rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground">
                  {ex}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ul className="divide-y rounded-xl border bg-card shadow-soft">
            {recent.map((m) => {
              const Icon =
                m.status === "echoue"
                  ? AlertCircleIcon
                  : m.status === "precision_requise"
                    ? HelpCircleIcon
                    : m.kind === "cleaning"
                      ? WandSparklesIcon
                      : MessageSquareTextIcon
              return (
                <li key={m.id}>
                  <Link href={`/projets/${m.projectId}/assistant`} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
                    <Icon className={cn("mt-0.5 size-4 shrink-0", m.status === "echoue" ? "text-destructive" : "text-brand-accent")} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{m.question}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {names.get(m.projectId) ?? "Projet archivé"} · {formatRelative(m.createdAt)}
                        {m.status === "echoue"
                          ? " · échec"
                          : m.status === "precision_requise"
                            ? " · précision demandée"
                            : m.answer
                              ? ` · ${m.answer}`
                              : ""}
                      </p>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <Suspense fallback={<PageSkeleton />}>
        <AssistantHome />
      </Suspense>
    </div>
  )
}
