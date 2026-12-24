"use client"

import { useMemo, useRef, useState } from "react"
import type EChartsReactCore from "echarts-for-react/lib/core"
import { DownloadIcon } from "lucide-react"

import { AnalysisChart } from "@/components/analysis/analysis-chart"
import type { ChartType } from "@/components/analysis/types"
import { downloadDataUrl, fileSlug } from "@/components/dashboards/export"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { parsePasted } from "@/lib/tools/paste-table"

const TYPES: [ChartType, string][] = [
  ["bar", "Barres"],
  ["horizontal_bar", "Barres horizontales"],
  ["stacked_bar", "Barres empilées"],
  ["line", "Courbe"],
  ["area", "Aire"],
  ["pie", "Camembert"],
  ["donut", "Anneau"],
]
const EXAMPLE = "Mois\tConakry\tKindia\nJanvier\t1 250 000\t640 000\nFévrier\t1 480 000\t590 000\nMars\t1 390 000\t720 000\nAvril\t1 720 000\t810 000"

export function ChartTool() {
  const chart = useRef<EChartsReactCore>(null)
  const [text, setText] = useState(EXAMPLE)
  const [type, setType] = useState<ChartType>("bar")
  const [title, setTitle] = useState("Ventes par ville")
  const parsed = useMemo(() => parsePasted(text), [text])

  function download() {
    const url = chart.current?.getEchartsInstance().getDataURL({ type: "png", pixelRatio: 3, backgroundColor: "#ffffff" })
    if (url) downloadDataUrl(url, `${fileSlug(title)}.png`)
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[380px_1fr]">
      <div className="space-y-4 rounded-xl border bg-card p-5 shadow-soft">
        <div className="grid gap-1.5">
          <Label htmlFor="chart-data">Votre tableau</Label>
          <Textarea id="chart-data" rows={10} className="font-mono text-[13px] whitespace-pre" value={text} onChange={(e) => setText(e.target.value)} />
          <p className="text-xs text-muted-foreground">Première ligne : les titres. Première colonne : les libellés. Colonnes suivantes : les nombres.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="chart-type">Type de graphique</Label>
          <NativeSelect id="chart-type" className="[&_select]:h-9" value={type} onChange={(e) => setType(e.target.value as ChartType)}>
            {TYPES.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="chart-title">Titre</Label>
          <Input id="chart-title" className="h-9" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>
      <div className="min-w-0 space-y-4 rounded-xl border bg-card p-5 shadow-soft">
        {parsed.ok ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold tracking-tight">{title || "Graphique"}</h2>
              <Button size="lg" onClick={download}>
                <DownloadIcon data-icon="inline-start" /> Télécharger l&apos;image
              </Button>
            </div>
            <AnalysisChart ref={chart} result={parsed.result} chart={type} height={420} ariaLabel={title || "Graphique"} />
            {(type === "pie" || type === "donut") && parsed.result.columns.length > 2 && (
              <p className="text-sm text-muted-foreground">Ce type de graphique montre seulement la première série.</p>
            )}
            {parsed.notes.map((n) => (
              <p key={n} className="text-sm text-muted-foreground">{n}</p>
            ))}
          </>
        ) : (
          <p role="alert" className="py-16 text-center text-sm text-muted-foreground">{parsed.error}</p>
        )}
      </div>
    </div>
  )
}
