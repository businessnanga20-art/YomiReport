"use client"

import { useEffect, useRef, useState } from "react"
import { CheckIcon, FileSpreadsheetIcon, LoaderIcon, SparklesIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { formatNumber } from "@/lib/format"

type Severity = "blocking" | "major" | "minor"

const ANOMALIES: {
  code: string
  title: string
  column: string
  rows: number
  severity: Severity
}[] = [
  { code: "TYP-06", title: "Montants en texte avec « GNF »", column: "Montant", rows: 3912, severity: "blocking" },
  { code: "TYP-03", title: "Dates dans 3 formats différents", column: "Date de vente", rows: 1248, severity: "major" },
  { code: "LOG-04", title: "Montant ≠ quantité × prix", column: "Montant", rows: 41, severity: "blocking" },
  { code: "DOU-01", title: "Lignes strictement identiques", column: "Toutes", rows: 87, severity: "major" },
  { code: "INC-01", title: "4 écritures de « Conakry »", column: "Ville", rows: 312, severity: "minor" },
]

const STEPS = [
  "Lecture du fichier…",
  "Profilage des colonnes…",
  "Détection des doublons…",
  "Contrôles logiques…",
  "Calcul du score…",
]

const DIMENSIONS = [
  { label: "Complétude", before: 71, after: 98 },
  { label: "Validité", before: 38, after: 96 },
  { label: "Unicité", before: 62, after: 100 },
  { label: "Cohérence", before: 44, after: 94 },
  { label: "Exactitude", before: 58, after: 93 },
  { label: "Structure", before: 80, after: 99 },
]

const SEVERITY_LABEL: Record<Severity, string> = {
  blocking: "Bloquante",
  major: "Importante",
  minor: "Mineure",
}

const SEVERITY_DOT: Record<Severity, string> = {
  blocking: "bg-severity-blocking",
  major: "bg-severity-major",
  minor: "bg-severity-minor",
}

/** Phases : 0 analyse · 1 résultats · 2 correction · 3 corrigé */
type Phase = 0 | 1 | 2 | 3

function useAnimatedNumber(target: number, duration = 1100) {
  const [value, setValue] = useState(target)
  const from = useRef(target)

  useEffect(() => {
    const start = performance.now()
    const initial = from.current
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const next = Math.round(initial + (target - initial) * eased)
      setValue(next)
      if (t < 1) frame = requestAnimationFrame(tick)
      else from.current = target
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  return value
}

function ScoreGauge({ score, phase }: { score: number; phase: Phase }) {
  const radius = 52
  const circumference = 2 * Math.PI * radius
  const arc = circumference * 0.75
  const offset = arc - (arc * score) / 100
  const color =
    score >= 90 ? "var(--success)" : score >= 70 ? "var(--severity-major)" : "var(--severity-blocking)"

  return (
    <div className="relative mx-auto size-[148px]">
      <svg viewBox="0 0 128 128" className="size-full -rotate-[225deg]" aria-hidden>
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${arc} ${circumference}`}
        />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${arc} ${circumference}`}
          strokeDashoffset={offset}
          style={{ transition: "stroke 400ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-1">
        <span className="tabular text-[40px] leading-none font-semibold tracking-tight">{score}</span>
        <span className="mt-1 text-[11px] text-muted-foreground">
          {phase === 0 ? "Analyse…" : "Score qualité / 100"}
        </span>
      </div>
    </div>
  )
}

export function HeroAuditDemo() {
  const [phase, setPhase] = useState<Phase>(0)
  const [step, setStep] = useState(0)
  const [visible, setVisible] = useState(0)

  // Machine à états de la démonstration, rejouée en boucle.
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms))

    const run = () => {
      setPhase(0)
      setStep(0)
      setVisible(0)
      STEPS.forEach((_, i) => at(450 * i, () => setStep(i)))
      at(450 * STEPS.length, () => setPhase(1))
      ANOMALIES.forEach((_, i) => at(450 * STEPS.length + 250 + i * 230, () => setVisible(i + 1)))
      at(6200, () => setPhase(2))
      at(7300, () => setPhase(3))
      at(12500, run)
    }
    run()
    return () => timers.forEach(clearTimeout)
  }, [])

  const target = phase === 0 ? 0 : phase === 3 ? 96 : 52
  const score = useAnimatedNumber(target, phase === 3 ? 1600 : 1100)
  const fixed = phase === 3

  return (
    <div className="relative">
      {/* Halo */}
      <div
        className="absolute -inset-x-10 -top-10 -bottom-16 -z-10 rounded-[40px] opacity-70 blur-3xl"
        style={{
          background:
            "radial-gradient(40% 50% at 30% 40%, color-mix(in oklab, var(--brand) 30%, transparent), transparent), radial-gradient(40% 50% at 75% 60%, color-mix(in oklab, var(--brand-accent) 25%, transparent), transparent)",
        }}
        aria-hidden
      />

      <div
        className="overflow-hidden rounded-2xl border bg-card shadow-lift"
        role="img"
        aria-label="Démonstration animée : audit d'un fichier de ventes, score de qualité passant de 52 à 96 après les corrections."
      >
        {/* Barre de fenêtre */}
        <div className="flex items-center gap-3 border-b bg-surface-2/60 px-4 py-2.5">
          <div className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-foreground/15" />
            <span className="size-2.5 rounded-full bg-foreground/15" />
            <span className="size-2.5 rounded-full bg-foreground/15" />
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <FileSpreadsheetIcon className="size-3.5 shrink-0 text-brand-accent" />
            <span className="truncate">Ventes 2026</span>
            <span className="opacity-50">/</span>
            <span className="truncate font-medium text-foreground">ventes_T3_brut.xlsx</span>
          </div>
          <span className="ml-auto hidden rounded-md border bg-card px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground sm:inline">
            5 000 lignes · 14 colonnes
          </span>
        </div>

        <div className="grid sm:grid-cols-[210px_minmax(0,1fr)]">
          {/* Score */}
          <div className="border-b p-5 sm:border-r sm:border-b-0">
            <ScoreGauge score={score} phase={phase} />
            <div className="mt-4 space-y-2">
              {DIMENSIONS.map((d) => {
                const v = phase === 0 ? 0 : fixed ? d.after : d.before
                return (
                  <div key={d.label} className="grid grid-cols-[72px_1fr_24px] items-center gap-2">
                    <span className="truncate text-[11px] text-muted-foreground">{d.label}</span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={cn(
                          "h-full rounded-full transition-[width] duration-1000 ease-out",
                          v >= 90 ? "bg-success" : v >= 60 ? "bg-severity-major" : "bg-severity-blocking"
                        )}
                        style={{ width: `${v}%` }}
                      />
                    </div>
                    <span className="tabular text-right text-[11px] text-muted-foreground">{v}</span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Anomalies */}
          <div className="flex min-h-[340px] flex-col p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold tracking-tight">
                {phase === 0 ? "Audit en cours" : fixed ? "Corrections appliquées" : "Anomalies détectées"}
              </p>
              {phase > 0 && (
                <div className="flex gap-1.5 text-[11px]">
                  <span className="rounded-md bg-severity-blocking/10 px-1.5 py-0.5 font-medium text-severity-blocking tabular">
                    {fixed ? 0 : 2} bloq.
                  </span>
                  <span className="rounded-md bg-severity-major/10 px-1.5 py-0.5 font-medium text-severity-major tabular">
                    {fixed ? 0 : 2} imp.
                  </span>
                  <span className="hidden rounded-md bg-severity-minor/10 px-1.5 py-0.5 font-medium text-severity-minor tabular sm:inline">
                    {fixed ? 0 : 1} min.
                  </span>
                </div>
              )}
            </div>

            {phase === 0 ? (
              <ol className="space-y-2.5">
                {STEPS.map((label, i) => (
                  <li
                    key={label}
                    className={cn(
                      "flex items-center gap-2.5 text-[13px] transition-opacity duration-300",
                      i > step ? "opacity-30" : "opacity-100"
                    )}
                  >
                    {i < step ? (
                      <CheckIcon className="size-4 text-success" />
                    ) : i === step ? (
                      <LoaderIcon className="size-4 animate-spin text-primary" />
                    ) : (
                      <span className="size-4 rounded-full border" />
                    )}
                    {label}
                  </li>
                ))}
                <li className="pt-3">
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-500"
                      style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
                    />
                  </div>
                </li>
              </ol>
            ) : (
              <ul className="space-y-1.5">
                {ANOMALIES.map((a, i) => (
                  <li
                    key={a.code}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border px-3 py-2 transition-all duration-500",
                      i < visible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
                      fixed ? "border-success/20 bg-success/[0.04]" : "bg-card",
                      i === 0 && !fixed && "ring-1 ring-primary/30"
                    )}
                    style={{ transitionDelay: fixed ? `${i * 90}ms` : "0ms" }}
                  >
                    {fixed ? (
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-white">
                        <CheckIcon className="size-3" strokeWidth={3} />
                      </span>
                    ) : (
                      <span className={cn("size-2 shrink-0 rounded-full", SEVERITY_DOT[a.severity])} />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-[12.5px] font-medium", fixed && "text-muted-foreground")}>
                        {a.title}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        <span className="font-mono">{a.code}</span> · {a.column} ·{" "}
                        <span className="tabular">{formatNumber(a.rows)}</span> lignes
                      </p>
                    </div>
                    <span
                      className={cn(
                        "hidden shrink-0 text-[10.5px] font-medium sm:inline",
                        fixed ? "text-success" : "text-muted-foreground"
                      )}
                    >
                      {fixed ? "Corrigée" : SEVERITY_LABEL[a.severity]}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {phase > 0 && (
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4">
                <p className="text-[11.5px] text-muted-foreground">
                  {fixed ? (
                    <>
                      <span className="font-medium text-success">+44 points</span> · nouvelle version
                      enregistrée
                    </>
                  ) : (
                    "5 corrections sûres prêtes"
                  )}
                </p>
                <span
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-all duration-300",
                    fixed
                      ? "bg-success/10 text-success"
                      : phase === 2
                        ? "scale-95 bg-primary text-primary-foreground ring-4 ring-primary/20"
                        : "bg-primary text-primary-foreground"
                  )}
                >
                  {fixed ? <CheckIcon className="size-3.5" /> : <SparklesIcon className="size-3.5" />}
                  {fixed ? "Fichier propre" : "Appliquer les corrections sûres"}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
