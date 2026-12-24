"use client"

import { useRouter } from "next/navigation"
import { useCallback, useRef, useState, useTransition } from "react"
import { AlertTriangleIcon, FileSpreadsheetIcon, Loader2Icon, UploadCloudIcon } from "lucide-react"
import { toast } from "sonner"

import { JobProgress } from "@/components/jobs/job-progress"
import { useJobs } from "@/components/jobs/use-jobs"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Progress } from "@/components/ui/progress"
import { formatBytes, formatNumber } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  type FilePreview,
  cancelImportAction,
  prepareUploadAction,
  previewImportAction,
  startImportAction,
} from "./import-actions"

type Step = "choose" | "uploading" | "preview" | "importing"

const TYPE_LABELS: Record<string, string> = {
  texte: "Texte",
  entier: "Entier",
  decimal: "Décimal",
  date: "Date",
  booleen: "Oui/Non",
  mixte: "Mixte",
  vide: "Vide",
}

const DELIMITERS: Record<string, string> = { ",": "Virgule ( , )", ";": "Point-virgule ( ; )", "\t": "Tabulation", "|": "Barre ( | )" }

/** Envoi direct vers le stockage (URL signée) avec suivi de progression. */
function uploadWithProgress(path: string, token: string, file: File, onProgress: (pct: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "")
    const url = `${base}/storage/v1/object/upload/sign/datasets/${path.split("/").map(encodeURIComponent).join("/")}?token=${encodeURIComponent(token)}`
    const xhr = new XMLHttpRequest()
    xhr.open("PUT", url)
    xhr.setRequestHeader("x-upsert", "false")
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream")
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error("L'envoi du fichier a échoué.")))
    xhr.onerror = () => reject(new Error("Connexion interrompue pendant l'envoi du fichier."))
    xhr.send(file)
  })
}

export function ImportWizard({ projectId, maxMb, trigger }: { projectId: string; maxMb: number; trigger: React.ReactNode }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>("choose")
  const [file, setFile] = useState<File | null>(null)
  const [uploadPct, setUploadPct] = useState(0)
  const [datasetId, setDatasetId] = useState<string | null>(null)
  const [preview, setPreview] = useState<FilePreview | null>(null)
  const [sheets, setSheets] = useState<string[]>([])
  const [headerRow, setHeaderRow] = useState<number | null>(null)
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [jobsInfo, setJobsInfo] = useState<{ datasetId: string; jobId: string; name: string }[]>([])
  const [pending, startTransition] = useTransition()
  const inputRef = useRef<HTMLInputElement>(null)
  const { jobs, done } = useJobs(jobsInfo.map((j) => j.jobId))

  const reset = () => {
    setStep("choose")
    setFile(null)
    setUploadPct(0)
    setDatasetId(null)
    setPreview(null)
    setSheets([])
    setHeaderRow(null)
    setName("")
    setError(null)
    setJobsInfo([])
  }

  const close = (value: boolean) => {
    if (value) return setOpen(true)
    if (step === "uploading") return
    if (datasetId && step === "preview") void cancelImportAction(datasetId)
    if (step === "importing") router.refresh()
    setOpen(false)
    setTimeout(reset, 200)
  }

  const loadPreview = useCallback((id: string, sheet?: string | null, header?: number | null) => {
    startTransition(async () => {
      const r = await previewImportAction(id, { sheet, headerRow: header })
      if (!r.ok) {
        setError(r.error)
        return
      }
      setError(null)
      setPreview(r.data!)
      setHeaderRow(r.data!.header_row)
      setSheets((prev) => (prev.length ? prev : r.data!.selected_sheet ? [r.data!.selected_sheet] : []))
    })
  }, [])

  const onFile = async (f: File | undefined) => {
    if (!f) return
    setError(null)
    if (!/\.(xlsx|xls|csv|tsv|txt)$/i.test(f.name)) {
      setError("Format non pris en charge : utilisez un fichier .xlsx, .xls, .csv, .tsv ou .txt.")
      return
    }
    if (f.size > maxMb * 1024 * 1024) {
      setError(`Le fichier dépasse ${maxMb} Mo, la taille maximale de votre formule.`)
      return
    }
    setFile(f)
    setName(f.name.replace(/\.[^.]+$/, ""))
    setStep("uploading")
    const prep = await prepareUploadAction(projectId, { name: f.name, size: f.size })
    if (!prep.ok) {
      setError(prep.error)
      setStep("choose")
      return
    }
    try {
      await uploadWithProgress(prep.data!.path, prep.data!.token, f, setUploadPct)
    } catch (e) {
      await cancelImportAction(prep.data!.datasetId)
      setError(e instanceof Error ? e.message : "L'envoi a échoué.")
      setStep("choose")
      return
    }
    setDatasetId(prep.data!.datasetId)
    setStep("preview")
    loadPreview(prep.data!.datasetId)
  }

  const start = () => {
    if (!datasetId) return
    startTransition(async () => {
      const r = await startImportAction(datasetId, {
        sheets: preview?.selected_sheet ? sheets : [],
        headerRow,
        name: name.trim() || undefined,
      })
      if (!r.ok) {
        setError(r.error)
        return
      }
      setJobsInfo(r.data!.jobs)
      setStep("importing")
    })
  }

  // Un fichier texte n'a pas de feuille à choisir (le moteur ne renvoie alors aucune feuille sélectionnée).
  const isExcel = Boolean(preview?.selected_sheet)

  return (
    <>
      <span onClick={() => setOpen(true)} className="contents">
        {trigger}
      </span>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="max-h-[92vh] overflow-x-hidden overflow-y-auto sm:max-w-4xl [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle>Importer un fichier</DialogTitle>
            <DialogDescription>
              Excel (.xlsx, .xls) ou texte (.csv, .tsv, .txt), {maxMb} Mo maximum. L&apos;audit démarre automatiquement après l&apos;import.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              {error}
            </div>
          )}

          {step === "choose" && (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                void onFile(e.dataTransfer.files?.[0])
              }}
              className={cn(
                "flex w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                dragOver ? "border-primary bg-primary/5" : "hover:border-primary/50 hover:bg-muted/40"
              )}
            >
              <UploadCloudIcon className="size-8 text-primary" aria-hidden />
              <span className="font-medium">Glissez votre fichier ici ou cliquez pour le choisir</span>
              <span className="text-sm text-muted-foreground">Encodage, séparateurs et ligne d&apos;en-tête sont détectés automatiquement.</span>
              <input
                ref={inputRef}
                type="file"
                className="sr-only"
                accept=".xlsx,.xls,.csv,.tsv,.txt"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </button>
          )}

          {step === "uploading" && file && (
            <div className="space-y-3 rounded-xl border p-5">
              <div className="flex items-center gap-3">
                <FileSpreadsheetIcon className="size-5 text-primary" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
                <span className="text-xs text-muted-foreground">{formatBytes(file.size)}</span>
              </div>
              <Progress value={uploadPct} aria-label="Envoi du fichier" />
              <p className="text-xs text-muted-foreground">Envoi sécurisé du fichier… {uploadPct} %</p>
            </div>
          )}

          {step === "preview" && (
            <div className="space-y-5">
              {!preview ? (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                  <Loader2Icon className="size-4 animate-spin" /> Analyse du fichier…
                </div>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="grid gap-1.5 sm:col-span-1">
                      <Label htmlFor="import-name">Nom du jeu de données</Label>
                      <Input id="import-name" className="h-9" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="import-header">Ligne d&apos;en-tête</Label>
                      <NativeSelect
                        id="import-header"
                        className="[&_select]:h-9"
                        value={headerRow === null ? "none" : String(headerRow)}
                        onChange={(e) => {
                          const v = e.target.value === "none" ? null : Number(e.target.value)
                          setHeaderRow(v)
                          loadPreview(datasetId!, sheets[0] ?? preview.selected_sheet, v)
                        }}
                      >
                        <option value="none">Pas d&apos;en-tête</option>
                        {Array.from({ length: 15 }).map((_, i) => (
                          <option key={i} value={i}>
                            Ligne {i + 1}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="grid gap-1.5 text-sm">
                      <span className="font-medium">Détection</span>
                      <span className="text-muted-foreground">
                        {formatNumber(preview.total_rows)} lignes · {preview.total_columns} colonnes
                        {preview.encoding ? ` · ${preview.encoding.toUpperCase()}` : ""}
                        {preview.delimiter ? ` · ${DELIMITERS[preview.delimiter] ?? preview.delimiter}` : ""}
                      </span>
                    </div>
                  </div>

                  {isExcel && (
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium">Feuilles à importer (chaque feuille devient un jeu de données)</legend>
                      <div className="flex flex-wrap gap-2">
                        {preview.sheets.map((s) => {
                          const checked = sheets.includes(s.name)
                          return (
                            <label
                              key={s.name}
                              className={cn(
                                "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors",
                                checked ? "border-primary bg-primary/5" : "hover:bg-muted"
                              )}
                            >
                              <input
                                type="checkbox"
                                className="accent-[var(--primary)]"
                                checked={checked}
                                onChange={() => {
                                  const next = checked ? sheets.filter((n) => n !== s.name) : [...sheets, s.name]
                                  setSheets(next)
                                  if (!checked) loadPreview(datasetId!, s.name, null)
                                }}
                              />
                              {s.name}
                              <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(s.rows)} l.</span>
                              {(s.has_merged_cells || s.multiple_tables_suspected) && (
                                <AlertTriangleIcon className="size-3.5 text-severity-major" aria-label="Avertissement" />
                              )}
                            </label>
                          )
                        })}
                      </div>
                    </fieldset>
                  )}

                  {preview.warnings.length > 0 && (
                    <ul className="space-y-1 rounded-lg border border-severity-major/25 bg-severity-major/5 p-3 text-sm">
                      {preview.warnings.map((w) => (
                        <li key={w} className="flex gap-2">
                          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-severity-major" />
                          {w}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className={cn("relative overflow-auto rounded-lg border", pending && "opacity-60")} style={{ maxHeight: 340 }}>
                    <table className="w-full border-collapse text-[13px]">
                      <thead className="sticky top-0 bg-surface-2">
                        <tr>
                          <th className="border-b px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground">#</th>
                          {preview.columns.map((c) => (
                            <th key={c} className="border-b border-l px-2 py-1.5 text-left font-medium whitespace-nowrap">
                              <div>{c}</div>
                              <Badge variant="outline" className="mt-1 font-normal">
                                {TYPE_LABELS[preview.detected_types[c]] ?? preview.detected_types[c] ?? "Texte"}
                              </Badge>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {preview.preview_rows.map((row, i) => (
                          <tr key={i} className="odd:bg-muted/30">
                            <td className="px-2 py-1 text-right font-mono text-[11px] text-muted-foreground tabular-nums">{i + 1}</td>
                            {row.map((v, j) => (
                              <td key={j} className="max-w-56 truncate border-l px-2 py-1 whitespace-nowrap">
                                {v ?? <span className="text-muted-foreground/50">—</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-muted-foreground">Aperçu des 50 premières lignes. Aucune donnée n&apos;est modifiée à l&apos;import.</p>
                </>
              )}
            </div>
          )}

          {step === "importing" && (
            <div className="space-y-5">
              {jobsInfo.map((j) => (
                <JobProgress key={j.jobId} job={jobs[j.jobId]} label={j.name} />
              ))}
              {!done && (
                <p className="text-xs text-muted-foreground">
                  Vous pouvez fermer cette fenêtre : le traitement continue et vous retrouverez le résultat dans le projet.
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            {step === "preview" && (
              <>
                <Button variant="outline" className="h-9" onClick={() => close(false)}>
                  Annuler
                </Button>
                <Button className="h-9" disabled={!preview || pending || (isExcel && sheets.length === 0)} onClick={start}>
                  {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                  Importer{isExcel && sheets.length > 1 ? ` ${sheets.length} feuilles` : ""}
                </Button>
              </>
            )}
            {step === "importing" && (
              <Button
                className="h-9"
                onClick={() => {
                  const first = jobsInfo.find((j) => jobs[j.jobId]?.status === "termine")
                  setOpen(false)
                  setTimeout(reset, 200)
                  if (done && first) router.push(`/projets/${projectId}/donnees/${first.datasetId}`)
                  else {
                    if (done) toast.error("L'import a échoué. Consultez le message ci-dessus.")
                    router.refresh()
                  }
                }}
              >
                {done ? "Voir les données" : "Fermer"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
