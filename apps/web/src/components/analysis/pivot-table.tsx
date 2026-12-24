import { cn } from "@/lib/utils"
import { formatValue, measuresOf, num } from "./chart-options"
import type { AnalysisResult } from "./types"

/** Tableau croisé : premier regroupement en lignes, les autres en colonnes, totaux si la mesure s'additionne. */
export function PivotTable({ result, className }: { result: AnalysisResult; className?: string }) {
  const d = result.columns.filter((c) => c.role === "dimension")
  const mea = measuresOf(result)[0]
  const text = (r: Record<string, unknown>, i: number) => String(r[d[i].key] ?? "—")
  const columnOf = (r: Record<string, unknown>) => d.slice(1).map((_, i) => text(r, i + 1)).join(" · ")
  const lines = [...new Set(result.rows.map((r) => text(r, 0)))].slice(0, 100)
  const columns = [...new Set(result.rows.map(columnOf))].slice(0, 30)
  const cells = new Map(result.rows.map((r) => [`${text(r, 0)}\u0000${columnOf(r)}`, num(r[mea.key])]))
  const at = (l: string, c: string) => cells.get(`${l}\u0000${c}`) ?? null
  const add = mea.agg === "sum" || mea.agg === "count" || mea.agg === "percent_of_total"
  const sum = (values: (number | null)[]) => values.reduce<number>((s, v) => s + (v ?? 0), 0)
  const cellClass = "px-3 py-1.5 text-right whitespace-nowrap tabular-nums"
  return (
    <div className={cn("overflow-auto rounded-lg border", className)}>
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted">
          <tr className="text-muted-foreground">
            <th scope="col" className="px-3 py-2 text-left font-medium whitespace-nowrap">{d[0].label}</th>
            {columns.map((c) => (
              <th key={c} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">{c}</th>
            ))}
            {add && <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l} className="border-t">
              <th scope="row" className="px-3 py-1.5 text-left font-medium whitespace-nowrap">{l}</th>
              {columns.map((c) => (
                <td key={c} className={cellClass}>{formatValue(at(l, c), mea)}</td>
              ))}
              {add && <td className={cn(cellClass, "font-medium")}>{formatValue(sum(columns.map((c) => at(l, c))), mea)}</td>}
            </tr>
          ))}
          {add && (
            <tr className="border-t bg-muted/50 font-medium">
              <th scope="row" className="px-3 py-1.5 text-left">Total</th>
              {columns.map((c) => (
                <td key={c} className={cellClass}>{formatValue(sum(lines.map((l) => at(l, c))), mea)}</td>
              ))}
              <td className={cellClass}>{formatValue(sum(lines.flatMap((l) => columns.map((c) => at(l, c)))), mea)}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
