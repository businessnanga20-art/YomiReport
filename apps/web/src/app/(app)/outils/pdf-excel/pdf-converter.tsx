"use client"

import { useRef, useState } from "react"
import { AlertTriangleIcon, DownloadIcon, FileTextIcon, Loader2Icon, UploadCloudIcon } from "lucide-react"

import { downloadBlob, fileSlug } from "@/components/dashboards/export"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatBytes, formatNumber } from "@/lib/format"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { type PdfResult, convertPdfAction, preparePdfAction } from "../actions"

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

export function PdfConverter() {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [pages, setPages] = useState("")
  const [combine, setCombine] = useState(false)
  const [step, setStep] = useState<null | "Envoi du document…" | "Lecture des tableaux…">(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<PdfResult | null>(null)
  const [dragOver, setDragOver] = useState(false)

  function choose(f: File | undefined) {
    if (!f) return
    setResult(null)
    setError(null)
    if (!/\.pdf$/i.test(f.name)) return setError("Choisissez un document PDF.")
    if (f.size > 20 * 1024 * 1024) return setError("Le document dépasse 20 Mo.")
    setFile(f)
  }

  async function convert() {
    if (!file) return
    setError(null)
    setResult(null)
    setStep("Envoi du document…")
    try {
      const prep = await preparePdfAction(file.size)
      if (!prep.ok) return setError(prep.error)
      const { id, path, token } = prep.data!
      // Le stockage refuse le type « PDF » : le document n'y passe que le temps de la conversion.
      const { error: sent } = await createClient()
        .storage.from("datasets")
        .uploadToSignedUrl(path, token, new Blob([file], { type: "application/octet-stream" }), { contentType: "application/octet-stream" })
      if (sent) return setError("L'envoi a échoué. Vérifiez votre connexion puis réessayez.")
      setStep("Lecture des tableaux…")
      const r = await convertPdfAction(id, pages, combine)
      if (r.ok) setResult(r.data!)
      else setError(r.error)
    } catch {
      setError("La conversion n'a pas abouti. Réessayez dans un instant.")
    } finally {
      setStep(null)
    }
  }

  function download() {
    if (!result || !file) return
    const bytes = Uint8Array.from(atob(result.file), (c) => c.charCodeAt(0))
    downloadBlob(new Blob([bytes], { type: XLSX }), `${fileSlug(file.name.replace(/\.pdf$/i, ""))}.xlsx`)
  }

  return (
    <div className="space-y-6">
      <div className="space-y-4 rounded-xl border bg-card p-5 shadow-soft">
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            choose(e.dataTransfer.files?.[0])
          }}
          className={cn(
            "flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            dragOver ? "border-primary bg-primary/5" : "hover:border-primary/50 hover:bg-muted/40"
          )}
        >
          {file ? <FileTextIcon className="size-7 text-primary" aria-hidden /> : <UploadCloudIcon className="size-7 text-primary" aria-hidden />}
          <span className="max-w-full truncate font-medium">{file ? file.name : "Glissez votre PDF ici ou cliquez pour le choisir"}</span>
          <span className="text-sm text-muted-foreground">{file ? `${formatBytes(file.size)} · cliquez pour changer` : "20 Mo et 60 pages au maximum"}</span>
        </button>
        <input ref={input} type="file" accept=".pdf,application/pdf" className="sr-only" tabIndex={-1} aria-label="Document PDF" onChange={(e) => choose(e.target.files?.[0])} />
        <div className="grid items-end gap-4 sm:grid-cols-[220px_1fr_auto]">
          <div className="grid gap-1.5">
            <Label htmlFor="pdf-pages">Pages à lire (facultatif)</Label>
            <Input id="pdf-pages" className="h-9" placeholder="Toutes, ou 1-3, 5" value={pages} onChange={(e) => setPages(e.target.value)} />
          </div>
          <label className="flex h-9 items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--primary)]" checked={combine} onChange={(e) => setCombine(e.target.checked)} />
            Réunir tous les tableaux dans une seule feuille
          </label>
          <Button size="lg" disabled={!file || step !== null} onClick={convert}>
            {step && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {step ?? "Convertir"}
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </div>
      )}

      {result && (
        <section aria-label="Résultat" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-medium">
              {result.tables.length} tableau{result.tables.length > 1 ? "x trouvés" : " trouvé"} sur {result.pages} page{result.pages > 1 ? "s" : ""}
            </p>
            <Button size="lg" onClick={download}>
              <DownloadIcon data-icon="inline-start" /> Télécharger l&apos;Excel
            </Button>
          </div>
          {result.warnings.map((w) => (
            <p key={w} className="text-sm text-muted-foreground">{w}</p>
          ))}
          {result.tables.slice(0, 10).map((t, n) => (
            <div key={n} className="overflow-hidden rounded-xl border bg-card">
              <p className="border-b px-4 py-2.5 text-sm">
                <span className="font-medium">Tableau {n + 1}</span>{" "}
                <span className="text-muted-foreground">
                  · {formatNumber(t.row_count)} lignes, {t.column_count} colonnes · page{t.pages.length > 1 ? `s ${t.pages[0]} à ${t.pages[t.pages.length - 1]}` : ` ${t.pages[0]}`}
                </span>
              </p>
              <div className="max-h-80 overflow-auto">
                <table className="w-full text-[13px]">
                  <tbody>
                    {t.preview.map((row, i) => (
                      <tr key={i} className={cn("border-t first:border-0", i === 0 && "bg-muted/50 font-medium")}>
                        {row.map((c, j) => (
                          <td key={j} className="max-w-72 truncate px-3 py-1.5">{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          <p className="text-sm text-muted-foreground">
            Aperçu des premières lignes. Pour analyser ces données, importez le classeur téléchargé dans l&apos;un de vos projets.
          </p>
        </section>
      )}
    </div>
  )
}
