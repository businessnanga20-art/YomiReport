import type { AnalysisResult } from "@/components/analysis/types"

/** Exports d'un élément de tableau de bord : CSV (UTF-8 avec BOM, séparateur « ; ») et PNG. */

export function fileSlug(title: string) {
  const base = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
  return base || "export"
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ""
  if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : ""
  const s = String(v)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function resultToCsv(result: AnalysisResult): string {
  const header = result.columns.map((c) => csvCell(c.label))
  const lines = result.rows.map((r) => result.columns.map((c) => csvCell(r[c.key])).join(";"))
  return "\uFEFF" + [header.join(";"), ...lines].join("\r\n")
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCsv(result: AnalysisResult, title: string) {
  downloadBlob(new Blob([resultToCsv(result)], { type: "text/csv;charset=utf-8" }), `${fileSlug(title)}.csv`)
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  const a = document.createElement("a")
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}
