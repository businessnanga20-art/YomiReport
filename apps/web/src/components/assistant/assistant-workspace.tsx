"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { usePathname, useRouter } from "next/navigation"
import {
  AlertCircleIcon,
  ArrowUpIcon,
  DatabaseIcon,
  HelpCircleIcon,
  MessageSquareTextIcon,
  RotateCcwIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { AnalysisAnswer } from "@/components/assistant/analysis-answer"
import { CleaningAnswer } from "@/components/assistant/cleaning-answer"
import { EXAMPLES, type DatasetOption, type MissionView, type Quota, type TargetOption } from "@/components/assistant/types"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { Progress } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import { formatDateTime, formatNumber } from "@/lib/format"
import { cn } from "@/lib/utils"
import { askAssistantAction, deleteMissionAction } from "@/app/(app)/projets/[projectId]/assistant/actions"

type Props = {
  projectId: string
  archived: boolean
  datasets: DatasetOption[]
  initialDatasetId: string
  initialMissions: MissionView[]
  initialQuota: Quota
  initialQuestion: string
  dashboards: TargetOption[]
  reports: TargetOption[]
  agents: { id: string; name: string; starters: string[] }[]
}

const STAGES = [
  "Lecture de la structure du jeu de données (sans données personnelles)…",
  "Construction du plan d'analyse…",
  "Calcul sur les données…",
  "Rédaction de la réponse…",
]

/** Barre de progression d'une mission en cours (durée typique : 10 à 40 secondes). */
function PendingAnswer({ question }: { question: string }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setElapsed((e) => e + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const pct = Math.min(92, Math.round(100 * (1 - Math.exp(-elapsed / 18))))
  const stage = STAGES[Math.min(STAGES.length - 1, Math.floor(elapsed / 6))]
  return (
    <div className="space-y-3">
      <UserBubble text={question} />
      <div className="space-y-3 rounded-xl border bg-card p-5 shadow-soft" aria-live="polite" aria-busy="true">
        <p className="flex items-center gap-2 text-sm font-medium">
          <SparklesIcon className="size-4 animate-pulse text-brand-accent" aria-hidden />
          {stage}
        </p>
        <Progress value={pct} aria-label="Progression de la mission" />
        <div className="space-y-2">
          <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      </div>
    </div>
  )
}

function UserBubble({ text, meta }: { text: string; meta?: string }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground">{text}</div>
      {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
    </div>
  )
}

export function AssistantWorkspace({
  projectId,
  archived,
  datasets,
  initialDatasetId,
  initialMissions,
  initialQuota,
  initialQuestion,
  dashboards: initialDashboards,
  reports: initialReports,
  agents,
}: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const [missions, setMissions] = useState(initialMissions)
  const [quota, setQuota] = useState(initialQuota)
  const [datasetId, setDatasetId] = useState(initialDatasetId)
  const [agentId, setAgentId] = useState("")
  const [question, setQuestion] = useState(initialQuestion)
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null)
  const [dashboards, setDashboards] = useState(initialDashboards)
  const [reports, setReports] = useState(initialReports)
  const [pending, start] = useTransition()
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const remaining = quota.limit === null ? null : Math.max(0, quota.limit - quota.used)
  const exhausted = remaining !== null && remaining <= 0
  const answered = new Set(missions.map((m) => m.previousId).filter(Boolean))

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [missions.length, pendingQuestion])

  function ask(text: string, previousMissionId: string | null = null) {
    const q = text.trim()
    if (q.length < 2 || pending) return
    setPendingQuestion(q)
    if (!previousMissionId) setQuestion("")
    start(async () => {
      const res = await askAssistantAction(projectId, {
        datasetId,
        question: q,
        previousMissionId,
        agentId: agentId || null,
      })
      setPendingQuestion(null)
      if (!res.ok) {
        toast.error(res.error)
        if (!previousMissionId) setQuestion(q)
        return
      }
      if (res.data) {
        const { mission, quota: q2, warning } = res.data
        setMissions((prev) => [...prev, mission])
        setQuota(q2)
        if (warning) toast.warning(warning)
      }
    })
  }

  function remove(id: string) {
    start(async () => {
      const res = await deleteMissionAction(projectId, id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setMissions((prev) => prev.filter((m) => m.id !== id))
    })
  }

  function changeDataset(id: string) {
    setDatasetId(id)
    router.replace(`${pathname}?jeu=${id}`, { scroll: false })
  }

  const readOnly = archived
  const current = datasets.find((d) => d.id === datasetId)
  const starters = agents.find((a) => a.id === agentId)?.starters ?? []

  return (
    <div className="flex min-h-[calc(100dvh-16rem)] flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <DatabaseIcon className="size-4 shrink-0 text-brand-accent" aria-hidden />
          {datasets.length > 1 ? (
            <NativeSelect
              aria-label="Jeu de données interrogé"
              className="w-72 max-w-full [&_select]:h-9"
              value={datasetId}
              onChange={(e) => changeDataset(e.target.value)}
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          ) : (
            <span className="truncate text-sm font-medium">{current?.name}</span>
          )}
          {agents.length > 0 && (
            <NativeSelect aria-label="Agent" className="w-56 max-w-full [&_select]:h-9" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <option value="">Assistant général</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          )}
          {current?.rowCount != null && <span className="text-sm text-muted-foreground">{formatNumber(current.rowCount)} lignes</span>}
        </div>
        <p className={cn("text-sm", exhausted ? "text-destructive" : "text-muted-foreground")}>
          {remaining === null
            ? `${formatNumber(quota.used)} question${quota.used > 1 ? "s" : ""} posée${quota.used > 1 ? "s" : ""} ce mois-ci`
            : `${formatNumber(remaining)} question${remaining > 1 ? "s" : ""} restante${remaining > 1 ? "s" : ""} ce mois-ci (sur ${formatNumber(quota.limit ?? 0)})`}
        </p>
      </div>

      <section aria-label="Conversation avec l'assistant" className="flex-1 space-y-8">
        {missions.length === 0 && !pendingQuestion && (
          <div className="rounded-xl border border-dashed bg-card/50 px-6 py-12 text-center">
            <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border bg-card shadow-soft">
              <MessageSquareTextIcon className="size-5 text-primary" aria-hidden />
            </div>
            <h2 className="text-base font-semibold tracking-tight">Posez une question ou décrivez une mission</h2>
            <p className="mx-auto mt-1.5 max-w-lg text-sm text-muted-foreground">
              L&apos;assistant construit un plan d&apos;analyse vérifié, le calcule sur vos données et vous explique le résultat. Il ne voit jamais
              vos données personnelles : seulement la structure du fichier et des statistiques agrégées.
            </p>
          </div>
        )}

        {missions.map((m) => (
          <article key={m.id} className="group space-y-3">
            <UserBubble text={m.question} meta={formatDateTime(m.createdAt)} />
            <div className="relative rounded-xl border bg-card p-5 shadow-soft">
              <Button
                variant="ghost"
                size="icon-xs"
                className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => remove(m.id)}
                aria-label="Supprimer cette mission de l'historique"
                disabled={pending}
              >
                <Trash2Icon />
              </Button>

              {m.status === "echoue" ? (
                <div className="flex items-start gap-3">
                  <AlertCircleIcon className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
                  <div className="space-y-2">
                    <p className="text-sm font-medium">La mission n&apos;a pas abouti.</p>
                    <p className="text-sm text-muted-foreground">{m.error}</p>
                    <Button variant="outline" size="sm" onClick={() => ask(m.question)} disabled={pending || exhausted}>
                      <RotateCcwIcon data-icon="inline-start" />
                      Réessayer
                    </Button>
                  </div>
                </div>
              ) : m.status === "precision_requise" && m.clarification ? (
                <div className="space-y-3">
                  <p className="flex items-start gap-2 text-sm font-medium">
                    <HelpCircleIcon className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />
                    {m.clarification.question}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {m.clarification.choices.map((c) => (
                      <Button key={c} variant="outline" size="sm" onClick={() => ask(c, m.id)} disabled={pending || exhausted || answered.has(m.id)}>
                        {c}
                      </Button>
                    ))}
                  </div>
                  {answered.has(m.id) && <p className="text-xs text-muted-foreground">Précision apportée ci-dessous.</p>}
                </div>
              ) : m.kind === "analysis" && m.result ? (
                <AnalysisAnswer
                  mission={{ ...m, result: m.result }}
                  dashboards={dashboards}
                  reports={reports}
                  onDashboardCreated={(t) => setDashboards((prev) => (prev.some((d) => d.id === t.id) ? prev : [...prev, t]))}
                  onReportCreated={(t) => setReports((prev) => (prev.some((d) => d.id === t.id) ? prev : [...prev, t]))}
                  readOnly={readOnly}
                />
              ) : m.kind === "cleaning" && m.recipe ? (
                <CleaningAnswer mission={{ ...m, recipe: m.recipe }} readOnly={readOnly} />
              ) : m.status === "en_attente" || m.status === "en_cours" ? (
                <p className="text-sm text-muted-foreground">Mission interrompue avant la fin. Relancez-la si besoin.</p>
              ) : (
                <p className="text-sm">{m.answer ?? "Aucune réponse."}</p>
              )}
            </div>
          </article>
        ))}

        {pendingQuestion && <PendingAnswer question={pendingQuestion} />}
        <div ref={endRef} />
      </section>

      <div className="sticky bottom-0 -mx-4 space-y-3 border-t bg-background/95 px-4 pt-4 pb-4 backdrop-blur sm:-mx-8 sm:px-8">
        <div className="flex flex-wrap gap-2" aria-label="Exemples de questions">
          {(starters.length ? starters : EXAMPLES).map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setQuestion(ex)
                inputRef.current?.focus()
              }}
              className="rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              {ex}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            ask(question)
          }}
          className="flex items-end gap-2 rounded-xl border bg-card p-2 shadow-soft focus-within:ring-3 focus-within:ring-ring/30"
        >
          <Textarea
            ref={inputRef}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(question)
              }
            }}
            placeholder="Posez une question ou décrivez une mission"
            aria-label="Posez une question ou décrivez une mission"
            maxLength={2000}
            rows={2}
            disabled={exhausted}
            className="min-h-12 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          />
          <Button type="submit" size="icon-lg" disabled={pending || question.trim().length < 2 || exhausted} aria-label="Envoyer">
            <ArrowUpIcon />
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          {exhausted
            ? "Quota de questions atteint pour ce mois : passez à une formule supérieure depuis la page Abonnement."
            : readOnly
              ? "Projet archivé : vous pouvez consulter et interroger les données, mais pas modifier les tableaux de bord, rapports ou corrections."
              : "Entrée pour envoyer, Maj + Entrée pour aller à la ligne. Chaque question consomme une question de votre quota mensuel."}
        </p>
      </div>
    </div>
  )
}
