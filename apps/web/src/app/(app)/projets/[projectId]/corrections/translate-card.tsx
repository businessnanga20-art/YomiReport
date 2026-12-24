"use client"

import { useState, useTransition } from "react"
import { LanguagesIcon, Loader2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { applyStepsAction } from "../quality-actions"
import { useWorkspaceJobs } from "../workspace-jobs"
import { proposeTranslationAction } from "./translate-actions"

/** Traduction des catégories d'une colonne : l'IA propose, l'utilisateur relit, le moteur remplace. */
export function TranslateCard({ projectId, datasetId, versionId, columns }: { projectId: string; datasetId: string; versionId: string; columns: string[] }) {
  const { track, busy } = useWorkspaceJobs()
  const [column, setColumn] = useState("")
  const [language, setLanguage] = useState("fr")
  const [mapping, setMapping] = useState<Record<string, string> | null>(null)
  const [pending, start] = useTransition()

  const propose = () =>
    start(async () => {
      const res = await proposeTranslationAction(projectId, { datasetId, column, language })
      if (res.ok) setMapping(res.data!)
      else toast.error(res.error)
    })
  const apply = () =>
    start(async () => {
      const kept = Object.fromEntries(Object.entries(mapping ?? {}).filter(([, v]) => v.trim()))
      const res = await applyStepsAction(datasetId, { versionId, steps: [{ op: "map_values", params: { column, mapping: kept } }], note: `Traduction de « ${column} »` })
      if (!res.ok) return void toast.error(res.error)
      if (res.data) track(res.data.jobId)
      setMapping(null)
      toast.success("Traduction lancée : une nouvelle version va être créée.")
    })

  return (
    <section aria-labelledby="translate-title" className="rounded-xl border bg-card p-5 shadow-soft">
      <h3 id="translate-title" className="flex items-center gap-2 text-base font-semibold tracking-tight">
        <LanguagesIcon className="size-4 text-muted-foreground" />
        Traduire une colonne de catégories
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">L&apos;IA propose une traduction que vous relisez. Les colonnes personnelles et les textes libres ne lui sont jamais transmis.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <NativeSelect
          aria-label="Colonne à traduire"
          className="[&_select]:h-9"
          value={column}
          onChange={(e) => {
            setColumn(e.target.value)
            setMapping(null)
          }}
        >
          <option value="">Colonne…</option>
          {columns.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Langue" className="[&_select]:h-9" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="fr">en français</option>
          <option value="en">en anglais</option>
          <option value="es">en espagnol</option>
          <option value="pt">en portugais</option>
          <option value="ar">en arabe</option>
        </NativeSelect>
        <Button variant="outline" className="h-9" disabled={!column || pending || busy} onClick={propose}>
          {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
          Proposer une traduction
        </Button>
      </div>
      {mapping && (
        <div className="mt-4 space-y-3">
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {Object.entries(mapping).map(([from, to]) => (
              <li key={from} className="grid items-center gap-2 text-sm sm:grid-cols-2">
                <span className="truncate">{from}</span>
                <Input aria-label={`Traduction de ${from}`} className="h-8" value={to} onChange={(e) => setMapping({ ...mapping, [from]: e.target.value })} />
              </li>
            ))}
          </ul>
          <Button className="h-9" disabled={pending || busy} onClick={apply}>
            Appliquer la traduction
          </Button>
        </div>
      )}
    </section>
  )
}
