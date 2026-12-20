import type { AnalysisResult, ChartType, WidgetConfig, WidgetPosition } from "@/components/analysis/types"

/** Types partagés navigateur / serveur des tableaux de bord. */

export type WidgetRecord = { id: string; type: ChartType; config: WidgetConfig; position: WidgetPosition }

export type WidgetOutcome = { ok: true; result: AnalysisResult } | { ok: false; error: string }

export type PeriodChoice = { relative?: string | null; start?: string | null; end?: string | null }

/** Valeurs choisies dans les filtres globaux (non enregistrées). */
export type FilterState = { period: PeriodChoice | null; values: Record<string, string> }

export type FilterOptions = {
  dateColumn: string | null
  dateBounds: { min: string | null; max: string | null } | null
  columns: { column: string; values: { value: string; count: number }[] }[]
}

export const EMPTY_FILTERS: FilterState = { period: null, values: {} }

/** Hauteur d'une rangée de la grille (px) et espacement. */
export const ROW_HEIGHT = 150
export const GRID_GAP = 16

export function widgetHeight(h: number) {
  return h * ROW_HEIGHT + (h - 1) * GRID_GAP
}

/** Recalcule x / y en remplissant les rangées de 12 colonnes dans l'ordre donné. */
export function packPositions<T extends { id: string; position: WidgetPosition }>(list: T[]): T[] {
  let x = 0
  let y = 0
  let rowH = 0
  return list.map((w) => {
    const width = Math.max(2, Math.min(12, w.position.w))
    if (x + width > 12) {
      y += rowH
      x = 0
      rowH = 0
    }
    const position = { x, y, w: width, h: w.position.h }
    x += width
    rowH = Math.max(rowH, w.position.h)
    return { ...w, position }
  })
}
