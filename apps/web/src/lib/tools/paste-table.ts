import type { AnalysisResult } from "@/components/analysis/types"

const MAX_ROWS = 200
const MAX_SERIES = 8

/** « 1 250,50 », « 1.250,50 », « 1,250.50 », « 12 % » → nombre ; sinon null. */
export function readNumber(text: string): number | null {
  let s = text.replace(/[\s\u00a0\u202f]/g, "")
  const percent = s.endsWith("%")
  if (percent) s = s.slice(0, -1)
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) && (s.includes(",") || s.split(".").length > 2)) s = s.replace(/\./g, "").replace(",", ".")
  else if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s) || /^-?\d{1,3}(,\d{3}){2,}$/.test(s)) s = s.replace(/,/g, "")
  else s = s.replace(",", ".")
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  return percent ? Number(s) / 100 : Number(s)
}

function splitLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = !quoted
    } else if (ch === sep && !quoted) {
      out.push(cell.trim())
      cell = ""
    } else cell += ch
  }
  return [...out, cell.trim()]
}

/** Tableau collé (Excel, CSV) → résultat affichable : 1re colonne = libellés, suivantes = séries. */
export function parsePasted(text: string): { ok: true; result: AnalysisResult; notes: string[] } | { ok: false; error: string } {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim())
  if (lines.length < 2) return { ok: false, error: "Collez au moins une ligne de titres et une ligne de valeurs." }
  const sep = ["\t", ";", ","].find((s) => lines[0].includes(s))
  if (!sep) return { ok: false, error: "Le tableau doit avoir au moins deux colonnes." }
  const [head, ...body] = lines.map((l) => splitLine(l, sep))
  const notes: string[] = []
  if (body.length > MAX_ROWS) notes.push(`Seules les ${MAX_ROWS} premières lignes sont affichées.`)
  const rows = body.slice(0, MAX_ROWS)
  const series: { j: number; percent: boolean }[] = []
  for (let j = 1; j < head.length; j++) {
    const cells = rows.map((r) => r[j] ?? "").filter(Boolean)
    if (cells.length && cells.every((c) => readNumber(c) !== null)) series.push({ j, percent: cells.every((c) => c.endsWith("%")) })
    else notes.push(`« ${head[j] || `Colonne ${j + 1}`} » n'est pas une colonne de nombres : elle est ignorée.`)
  }
  if (!series.length) return { ok: false, error: "Aucune colonne de nombres n'a été trouvée après la première colonne." }
  if (series.length > MAX_SERIES) notes.push(`Seules les ${MAX_SERIES} premières séries sont affichées.`)
  const kept = series.slice(0, MAX_SERIES)
  return {
    ok: true,
    notes,
    result: {
      columns: [
        { key: "d", label: head[0] || "Libellé", role: "dimension", type: "text" },
        ...kept.map(({ j, percent }) => ({ key: `m${j}`, label: head[j] || `Colonne ${j + 1}`, role: "measure" as const, type: percent ? "percent" : "number" })),
      ],
      rows: rows.map((r) => ({ d: r[0] || "—", ...Object.fromEntries(kept.map(({ j }) => [`m${j}`, r[j] ? readNumber(r[j]) : null])) })),
      row_count: rows.length,
      chart: "bar",
      plan: {},
    },
  }
}
