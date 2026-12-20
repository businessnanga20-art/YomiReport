"use client"

import { useState, useTransition } from "react"
import { DownloadIcon, Loader2Icon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { deleteOrganizationAction } from "./actions"

/** Export complet des données de l'organisation (archive ZIP). */
export function ExportCard({ retentionDays }: { retentionDays: number }) {
  const [loading, setLoading] = useState(false)

  async function download() {
    setLoading(true)
    try {
      const res = await fetch("/api/organisation/export", { cache: "no-store" })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(body?.error ?? "L'export a échoué. Réessayez dans un instant.")
        return
      }
      const blob = await res.blob()
      const disposition = res.headers.get("content-disposition") ?? ""
      const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "yomireport_export.zip"
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = name
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      toast.success("Archive téléchargée.")
    } catch {
      toast.error("Le téléchargement a été interrompu. Vérifiez votre connexion puis réessayez.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Vos données</CardTitle>
        <CardDescription>
          Les fichiers d&apos;origine que vous importez sont supprimés automatiquement {retentionDays} jours après leur envoi
          (durée réglable ci-dessus). Les données nettoyées, audits, indicateurs et rapports sont conservés.
        </CardDescription>
      </CardHeader>
      <CardContent className="mt-4 space-y-3">
        <p className="text-sm text-muted-foreground">
          Téléchargez à tout moment une archive ZIP contenant toutes les informations de l&apos;organisation (projets, jeux de
          données, audits, indicateurs, tableaux de bord, rapports, membres) au format JSON, ainsi que la version courante de
          chaque jeu de données au format Parquet, les derniers rapports générés et vos factures.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" className="h-9" onClick={download} disabled={loading}>
            {loading ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <DownloadIcon data-icon="inline-start" />}
            {loading ? "Préparation de l'archive…" : "Exporter toutes les données"}
          </Button>
          {loading && (
            <span className="text-xs text-muted-foreground" role="status">
              Cela peut prendre une à deux minutes pour une organisation volumineuse.
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/** Zone de danger : suppression complète de l'organisation. */
export function DangerZoneCard({ orgName }: { orgName: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle className="text-destructive">Zone de danger</CardTitle>
        <CardDescription>
          La suppression de l&apos;organisation efface définitivement ses projets, jeux de données, fichiers, audits,
          indicateurs, tableaux de bord, rapports, factures et l&apos;accès de tous ses membres. Exportez vos données avant
          si vous souhaitez les conserver.
        </CardDescription>
      </CardHeader>
      <CardContent className="mt-4">
        <Button variant="destructive" className="h-9" onClick={() => setOpen(true)}>
          <Trash2Icon data-icon="inline-start" />
          Supprimer l&apos;organisation
        </Button>
      </CardContent>
      {open && <DeleteOrganizationDialog orgName={orgName} onClose={() => setOpen(false)} />}
    </Card>
  )
}

function DeleteOrganizationDialog({ orgName, onClose }: { orgName: string; onClose: () => void }) {
  const [pending, startTransition] = useTransition()
  const [understood, setUnderstood] = useState(false)
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const ready = understood && name.trim() === orgName.trim()

  function submit() {
    setError(null)
    startTransition(async () => {
      try {
        const r = await deleteOrganizationAction({ confirmName: name })
        if (!r.ok) setError(r.fieldErrors?.confirmName ?? r.error)
      } catch (e) {
        // La redirection après suppression est transmise telle quelle à Next.js.
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) {
          throw e
        }
        setError("Une erreur inattendue s'est produite. Réessayez dans un instant.")
      }
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Supprimer « {orgName} » ?</DialogTitle>
          <DialogDescription>
            Cette action est irréversible. Toutes les données de l&apos;organisation seront effacées et aucun membre ne pourra
            plus y accéder.
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-destructive"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          Je comprends que les données de cette organisation seront perdues définitivement.
        </label>
        <Field id="delete-org-name" label={`Pour confirmer, saisissez : ${orgName}`}>
          <Input
            id="delete-org-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            className="h-9"
            onKeyDown={(e) => {
              if (e.key === "Enter" && ready && !pending) submit()
            }}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" className="h-9" onClick={onClose} disabled={pending}>
            Annuler
          </Button>
          <Button variant="destructive" className="h-9" disabled={!ready || pending} onClick={submit}>
            {pending ? "Suppression en cours…" : "Supprimer définitivement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
