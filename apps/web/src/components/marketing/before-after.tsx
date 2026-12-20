"use client"

import { useState } from "react"
import { CheckIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react"

import { cn } from "@/lib/utils"

type Issue = "blocking" | "major" | "minor"
type Cell = { v: string; issue?: Issue; note?: string }

const HEADERS = ["Date de vente", "Client", "Ville", "Qté", "Prix unit.", "Montant (GNF)"]

const RAW: Cell[][] = [
  [{ v: "03/09/2026" }, { v: "Mamadou Diallo" }, { v: "Conakry" }, { v: "12" }, { v: "45 000" }, { v: "540 000 GNF", issue: "blocking", note: "Texte avec monnaie" }],
  [{ v: "2026-09-04", issue: "major", note: "Autre format" }, { v: "DIALLO Mamadou", issue: "major", note: "Quasi-doublon" }, { v: "conakry", issue: "minor", note: "Casse" }, { v: "12" }, { v: "45 000" }, { v: "540000" }],
  [{ v: "45903", issue: "major", note: "Numéro de série Excel" }, { v: "Fatoumata Camara " , issue: "minor", note: "Espace en fin" }, { v: "CKY", issue: "minor", note: "Variante" }, { v: "-4", issue: "blocking", note: "Quantité négative" }, { v: "18 500" }, { v: "74 000" }],
  [{ v: "12 sept. 2026", issue: "major", note: "Date en texte" }, { v: "Ibrahima Sow" }, { v: "Kankan" }, { v: "8" }, { v: "22 000" }, { v: "196 000", issue: "blocking", note: "≠ quantité × prix" }],
  [{ v: "N/A", issue: "major", note: "Faux vide" }, { v: "Aïssatou BaldÃ©", issue: "minor", note: "Encodage cassé" }, { v: "Conakri", issue: "minor", note: "Faute de frappe" }, { v: "3" }, { v: "1.250,50", issue: "major", note: "Séparateurs incohérents" }, { v: "3 751,5" }],
]

const CLEAN: Cell[][] = [
  [{ v: "03/09/2026" }, { v: "Mamadou Diallo" }, { v: "Conakry" }, { v: "12" }, { v: "45 000" }, { v: "540 000" }],
  [{ v: "18/09/2026" }, { v: "Fatoumata Camara" }, { v: "Conakry" }, { v: "4" }, { v: "18 500" }, { v: "74 000" }],
  [{ v: "12/09/2026" }, { v: "Ibrahima Sow" }, { v: "Kankan" }, { v: "8" }, { v: "22 000" }, { v: "176 000" }],
  [{ v: "—", note: "À vérifier" }, { v: "Aïssatou Baldé" }, { v: "Conakry" }, { v: "3" }, { v: "1 250,50" }, { v: "3 751,50" }],
]

const ISSUE_STYLE: Record<Issue, string> = {
  blocking: "decoration-severity-blocking bg-severity-blocking/[0.07]",
  major: "decoration-severity-major bg-severity-major/[0.07]",
  minor: "decoration-severity-minor bg-severity-minor/[0.06]",
}

const STEPS = [
  "Dates harmonisées (3 formats → JJ/MM/AAAA)",
  "Montants convertis en nombres",
  "Doublon fusionné (Mamadou Diallo)",
  "« conakry », « CKY », « Conakri » → Conakry",
  "Quantité négative corrigée après validation",
  "Montant recalculé : quantité × prix",
  "Accents réparés, espaces supprimés",
]

export function BeforeAfter() {
  const [clean, setClean] = useState(false)
  const rows = clean ? CLEAN : RAW

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="overflow-hidden rounded-xl border bg-card shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <div
            role="tablist"
            aria-label="Afficher les données"
            className="inline-flex rounded-lg bg-surface-2 p-1"
          >
            {[
              { id: false, label: "Données brutes" },
              { id: true, label: "Données propres" },
            ].map((t) => (
              <button
                key={t.label}
                role="tab"
                type="button"
                aria-selected={clean === t.id}
                onClick={() => setClean(t.id)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition-all duration-200",
                  clean === t.id
                    ? "bg-card text-foreground shadow-soft"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-sm">
            {clean ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-success">
                <CheckIcon className="size-4" /> Score 97 / 100
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-severity-blocking">
                <TriangleAlertIcon className="size-4" /> 14 anomalies · score 48
              </span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b bg-surface-2/60">
                <th className="w-10 px-3 py-2.5 text-left font-mono text-[11px] font-normal text-muted-foreground">
                  #
                </th>
                {HEADERS.map((h) => (
                  <th key={h} className="px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody key={String(clean)} className="animate-in fade-in duration-300">
              {rows.map((row, r) => (
                <tr key={r} className="border-b last:border-0">
                  <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">{r + 1}</td>
                  {row.map((cell, c) => (
                    <td key={c} className="px-3 py-1.5">
                      <span
                        title={cell.note}
                        className={cn(
                          "inline-block rounded px-1.5 py-1 whitespace-pre",
                          c >= 3 && "font-mono text-[12.5px]",
                          cell.issue && "underline decoration-2 underline-offset-4",
                          cell.issue && ISSUE_STYLE[cell.issue],
                          cell.note && !cell.issue && "text-muted-foreground italic"
                        )}
                      >
                        {cell.v}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t bg-surface-2/40 px-4 py-2.5 text-xs text-muted-foreground">
          {clean
            ? "5 lignes → 4 : le doublon a été fusionné. La ligne sans date reste signalée « à vérifier » : rien n'est inventé."
            : "Survolez une cellule soulignée pour voir l'anomalie détectée."}
        </p>
      </div>

      <div className="rounded-xl border bg-card p-5 shadow-soft">
        <div className="mb-4 flex items-center gap-2">
          <SparklesIcon className="size-4 text-primary" />
          <p className="text-sm font-semibold">Plan de correction validé</p>
        </div>
        <ol className="space-y-2.5">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-start gap-2.5 text-[13px]">
              <span
                className={cn(
                  "mt-px flex size-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold transition-colors duration-300",
                  clean ? "bg-success text-white" : "bg-surface-2 text-muted-foreground"
                )}
                style={{ transitionDelay: `${i * 60}ms` }}
              >
                {clean ? <CheckIcon className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn(!clean && "text-muted-foreground")}>{s}</span>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={() => setClean((v) => !v)}
          className="mt-5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          {clean ? "Revoir les données brutes" : "Appliquer le plan"}
        </button>
      </div>
    </div>
  )
}
