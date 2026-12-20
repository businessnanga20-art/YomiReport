import type { AnalysisResult } from "@/components/analysis/types"

function cell(value: unknown): string {
  if (value === null || value === undefined) return ""
  const text = typeof value === "number" ? String(value).replace(".", ",") : String(value)
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** CSV (UTF-8 avec BOM, séparateur « ; » pour Excel en français) d'un résultat d'analyse. */
export function resultToCsv(result: AnalysisResult): string {
  const cols = result.columns
  const lines = [cols.map((c) => cell(c.label)).join(";")]
  for (const row of result.rows) lines.push(cols.map((c) => cell(row[c.key])).join(";"))
  return "\uFEFF" + lines.join("\r\n")
}

export function downloadCsv(result: AnalysisResult, name: string) {
  const blob = new Blob([resultToCsv(result)], {
    type: "text/csv;charset=utf-8",
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `${
    name
      .replace(/[^\p{L}\p{N} _-]+/gu, "")
      .trim()
      .slice(0, 80) || "resultat"
  }.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
