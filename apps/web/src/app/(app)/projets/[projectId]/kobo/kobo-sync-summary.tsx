"use client"

import { AlertTriangleIcon, TableIcon } from "lucide-react"

import { formatNumber } from "@/lib/format"

type RecipeReport = {
  name: string
  applied: { index: number; description?: string }[]
  failed: { index: number; op?: string | null; reason: string }[]
}

type SyncResult = {
  submissions?: number
  tables?: { dataset_id: string; name: string; rows: number; columns: number; recipe: RecipeReport | null }[]
  skipped_empty?: string[]
}

/** Résumé d'une synchronisation KoboToolbox (résultat du traitement kobo_sync). */
export function KoboSyncSummary({ result }: { result: unknown }) {
  const r = (result ?? {}) as SyncResult
  if (!r.tables?.length) return null
  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
      {typeof r.submissions === "number" && (
        <p className="text-muted-foreground">
          {formatNumber(r.submissions)} soumission{r.submissions > 1 ? "s" : ""} importée{r.submissions > 1 ? "s" : ""}.
        </p>
      )}
      <ul className="space-y-2">
        {r.tables.map((t) => (
          <li key={t.dataset_id} className="space-y-1">
            <p className="flex items-center gap-2">
              <TableIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {formatNumber(t.rows)} lignes · {t.columns} colonnes
              </span>
            </p>
            {t.recipe && (
              <div className="ml-5.5 text-xs">
                <p className="text-muted-foreground">
                  Recette « {t.recipe.name} » : {t.recipe.applied.length} étape{t.recipe.applied.length > 1 ? "s" : ""} appliquée
                  {t.recipe.applied.length > 1 ? "s" : ""}
                  {t.recipe.failed.length > 0 ? `, ${t.recipe.failed.length} non appliquée${t.recipe.failed.length > 1 ? "s" : ""}` : ""}.
                </p>
                {t.recipe.failed.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-severity-major">
                    {t.recipe.failed.map((f) => (
                      <li key={f.index} className="flex items-start gap-1.5">
                        <AlertTriangleIcon className="mt-0.5 size-3 shrink-0" />
                        <span>
                          Étape {f.index + 1} : {f.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {r.skipped_empty && r.skipped_empty.length > 0 && (
        <p className="text-xs text-muted-foreground">Tables sans aucune ligne dans les réponses actuelles, laissées inchangées : {r.skipped_empty.join(", ")}.</p>
      )}
    </div>
  )
}
