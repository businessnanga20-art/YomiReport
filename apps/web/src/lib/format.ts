import { formatDistanceToNow } from "date-fns"
import { fr } from "date-fns/locale"

/** Formats français : 1 250 000 · 12,5 % · 14 déc. 2026 */

const numberFmt = new Intl.NumberFormat("fr-FR")
const percentFmt = new Intl.NumberFormat("fr-FR", {
  style: "percent",
  maximumFractionDigits: 1,
})
const dateFmt = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

export function formatNumber(value: number, fractionDigits?: number): string {
  if (fractionDigits === undefined) return numberFmt.format(value)
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value)
}

/** value attendu entre 0 et 1 */
export function formatPercent(value: number): string {
  return percentFmt.format(value)
}

export function formatDate(value: Date | string | number): string {
  return dateFmt.format(new Date(value))
}

export function formatCurrency(value: number, currency = "GNF"): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "GNF" || currency === "XOF" ? 0 : 2,
  }).format(value)
}

/** « il y a 3 jours » (date-fns, locale française). */
export function formatRelative(value: Date | string | number): string {
  return formatDistanceToNow(new Date(value), { addSuffix: true, locale: fr })
}

export function formatDateTime(value: Date | string | number): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value))
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  const units = ["Ko", "Mo", "Go", "To"]
  let value = bytes / 1024
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${formatNumber(value, value < 10 ? 1 : 0)} ${units[i]}`
}

/** Vrai si la date est passée (à appeler côté serveur, au moment de la requête). */
export function isPast(value: Date | string | number): boolean {
  return new Date(value).getTime() < Date.now()
}

/** Nombre de jours (arrondi au supérieur) jusqu'à la date ; négatif si passée. À appeler côté serveur. */
export function daysUntil(value: Date | string | number): number {
  return Math.ceil((new Date(value).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
}
