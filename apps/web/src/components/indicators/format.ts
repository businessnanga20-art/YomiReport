/** Formats d'affichage des indicateurs (navigateur et serveur). */

export type IndicatorFormat = "nombre" | "pourcentage" | "monnaie"
export type IndicatorStatus = "vert" | "orange" | "rouge"
export type Direction = "higher_is_better" | "lower_is_better"

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
const pf = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 })

export const FORMAT_LABELS: Record<IndicatorFormat, string> = {
  nombre: "Nombre",
  pourcentage: "Pourcentage",
  monnaie: "Monnaie",
}

export function formatIndicatorValue(value: unknown, format: IndicatorFormat = "nombre", unit?: string | null): string {
  if (value === null || value === undefined || value === "") return "—"
  if (typeof value !== "number" || !Number.isFinite(value)) return String(value)
  if (format === "pourcentage") return pf.format(value)
  const text = Math.abs(value) >= 1000 ? nf0.format(value) : nf.format(value)
  return unit ? `${text} ${unit}` : text
}

/** Écart absolu (en points pour un pourcentage). */
export function formatDiff(value: unknown, format: IndicatorFormat = "nombre", unit?: string | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—"
  const sign = value > 0 ? "+" : value < 0 ? "−" : ""
  if (format === "pourcentage") return `${sign}${nf.format(Math.abs(value) * 100)} pts`
  return sign + formatIndicatorValue(Math.abs(value), format, unit)
}

export function formatPct(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—"
  const sign = value > 0 ? "+" : value < 0 ? "−" : ""
  return sign + pf.format(Math.abs(value))
}

/** La cible d'un indicateur en pourcentage est saisie en % (ex. 80 pour 80 %). */
export function formatTarget(target: number | null | undefined, format: IndicatorFormat = "nombre", unit?: string | null): string {
  if (target === null || target === undefined) return "—"
  if (format === "pourcentage") return `${nf.format(target)} %`
  return formatIndicatorValue(target, format, unit)
}

/** Tendance : bonne, mauvaise ou neutre selon le sens de l'indicateur. */
export function trendTone(delta: unknown, direction: Direction = "higher_is_better"): "up-good" | "down-bad" | "up-bad" | "down-good" | "flat" {
  if (typeof delta !== "number" || !Number.isFinite(delta) || delta === 0) return "flat"
  const good = direction === "higher_is_better" ? delta > 0 : delta < 0
  if (delta > 0) return good ? "up-good" : "up-bad"
  return good ? "down-good" : "down-bad"
}

export const STATUS_LABELS: Record<IndicatorStatus, string> = {
  vert: "Objectif atteint",
  orange: "À surveiller",
  rouge: "En alerte",
}
