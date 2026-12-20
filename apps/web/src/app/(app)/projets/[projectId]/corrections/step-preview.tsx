"use client"

import { AlertTriangleIcon, InfoIcon } from "lucide-react"

import { formatNumber } from "@/lib/format"
import { type PreviewResult, cellText } from "@/lib/quality"
import { cn } from "@/lib/utils"

function SimpleTable({ columns, rows, positions, caption }: { columns: string[]; rows: Record<string, unknown>[]; positions?: number[]; caption: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{caption}</p>
      <div className="max-h-72 overflow-auto rounded-lg border">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-2.5 py-1.5 font-medium">Ligne</th>
              {columns.map((c) => (
                <th key={c} className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="px-2.5 py-1 text-muted-foreground tabular-nums">{(positions?.[i] ?? i) + 1}</td>
                {columns.map((c) => (
                  <td key={c} className="max-w-48 truncate px-2.5 py-1 font-mono text-xs">
                    {cellText(r[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Avant / après d'une étape sur un échantillon (section 6.1). */
export function StepPreview({ preview }: { preview: PreviewResult }) {
  const dropped = preview.before_columns.filter((c) => !preview.columns.includes(c))
  const added = preview.columns.filter((c) => !preview.before_columns.includes(c))
  const shown = preview.changed_columns.length ? preview.changed_columns : preview.columns.slice(0, 6)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-lg bg-primary/5 px-3 py-1.5">
          <span className="font-semibold tabular-nums">{formatNumber(preview.rows_affected)}</span> ligne{preview.rows_affected > 1 ? "s" : ""}{" "}
          {preview.kind === "remove" ? "supprimée" : "modifiée"}
          {preview.rows_affected > 1 ? "s" : ""}
        </span>
        {preview.kind === "update" && (
          <span className="rounded-lg bg-muted px-3 py-1.5">
            <span className="font-semibold tabular-nums">{formatNumber(preview.cells_changed)}</span> cellule{preview.cells_changed > 1 ? "s" : ""} changée
            {preview.cells_changed > 1 ? "s" : ""}
          </span>
        )}
        {dropped.length > 0 && <span className="rounded-lg bg-destructive/10 px-3 py-1.5 text-destructive">Colonne(s) supprimée(s) : {dropped.join(", ")}</span>}
        {added.length > 0 && <span className="rounded-lg bg-success/10 px-3 py-1.5 text-success">Nouvelle(s) colonne(s) : {added.join(", ")}</span>}
      </div>
      {preview.description && <p className="text-sm text-muted-foreground">{preview.description}</p>}
      {preview.warnings.map((w, i) => (
        <p key={i} className="flex items-start gap-2 rounded-lg border border-severity-major/30 bg-severity-major/5 px-3 py-2 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-severity-major" />
          {w}
        </p>
      ))}
      {preview.note && (
        <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
          <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {preview.note}
        </p>
      )}

      {preview.before.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          Aucune ligne ne serait modifiée par cette étape sur la version actuelle.
        </p>
      ) : preview.kind === "update" ? (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Avant → après (échantillon de {preview.before.length} ligne{preview.before.length > 1 ? "s" : ""})
          </p>
          <div className="max-h-80 overflow-auto rounded-lg border">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Ligne</th>
                  {shown.map((c) => (
                    <th key={c} className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {preview.before.map((row, i) => (
                  <tr key={i}>
                    <td className="px-2.5 py-1 align-top text-muted-foreground tabular-nums">{(preview.row_positions[i] ?? i) + 1}</td>
                    {shown.map((c) => {
                      const before = row[c]
                      const after = preview.after[i]?.[c]
                      const changed = JSON.stringify(before ?? null) !== JSON.stringify(after ?? null)
                      return (
                        <td key={c} className="max-w-64 px-2.5 py-1 align-top font-mono text-xs">
                          {changed ? (
                            <span className="flex flex-col">
                              <span className="truncate text-muted-foreground line-through decoration-destructive/50">{cellText(before)}</span>
                              <span className="truncate text-success">{cellText(after)}</span>
                            </span>
                          ) : (
                            <span className="truncate">{cellText(after ?? before)}</span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : preview.kind === "remove" ? (
        <SimpleTable
          caption={`Lignes qui seront supprimées (échantillon de ${preview.before.length})`}
          columns={preview.before_columns.slice(0, 8)}
          rows={preview.before}
          positions={preview.row_positions}
        />
      ) : (
        <div className={cn("grid gap-4", "lg:grid-cols-2")}>
          <SimpleTable caption="Avant" columns={preview.before_columns.slice(0, 8)} rows={preview.before.slice(0, 10)} />
          <SimpleTable caption="Après" columns={preview.columns.slice(0, 8)} rows={preview.after.slice(0, 10)} />
        </div>
      )}
    </div>
  )
}
