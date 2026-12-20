"use client"

import Link from "next/link"
import { useState } from "react"
import { DownloadIcon, FileCodeIcon, FileSpreadsheetIcon, FileTextIcon, Loader2Icon, LockIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

type Format = "xlsx" | "csv" | "py" | "r"

function filenameFrom(header: string | null, fallback: string) {
  if (!header) return fallback
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (star) return decodeURIComponent(star[1])
  const plain = /filename="?([^";]+)"?/i.exec(header)
  return plain?.[1] ?? fallback
}

/** Export des données propres (Excel, CSV) et du script de nettoyage (Python, R). */
export function ExportMenu({ datasetId, scriptAllowed }: { datasetId: string; scriptAllowed: boolean }) {
  const [pending, setPending] = useState<Format | null>(null)
  const [upgrade, setUpgrade] = useState(false)

  async function download(format: Format, separator?: string) {
    if ((format === "py" || format === "r") && !scriptAllowed) {
      setUpgrade(true)
      return
    }
    setPending(format)
    try {
      const qs = new URLSearchParams({ format })
      if (separator) qs.set("separator", separator)
      const res = await fetch(`/api/donnees/${datasetId}/export?${qs}`)
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(data?.error ?? "L'export a échoué. Réessayez dans un instant.")
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filenameFrom(res.headers.get("content-disposition"), `export.${format}`)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast.success("Fichier téléchargé.")
    } catch {
      toast.error("Impossible de joindre le serveur. Vérifiez votre connexion internet.")
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" className="h-9" disabled={pending !== null} />}>
          {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
          Exporter
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Données propres</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => download("xlsx")}>
              <FileSpreadsheetIcon />
              Excel (.xlsx) avec dictionnaire
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => download("csv", ";")}>
              <FileTextIcon />
              CSV — séparateur point-virgule
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => download("csv", ",")}>
              <FileTextIcon />
              CSV — séparateur virgule
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Script de nettoyage</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => download("py")}>
              <FileCodeIcon />
              Python (pandas)
              {!scriptAllowed && <LockIcon className="ml-auto size-3.5 text-muted-foreground" aria-label="Formule supérieure" />}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => download("r")}>
              <FileCodeIcon />
              R (tidyverse)
              {!scriptAllowed && <LockIcon className="ml-auto size-3.5 text-muted-foreground" aria-label="Formule supérieure" />}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {upgrade && (
        <div role="status" className="fixed right-4 bottom-4 z-50 max-w-sm rounded-xl border bg-popover p-4 text-sm shadow-lg">
          <p className="font-medium">Export du script réservé aux formules payantes</p>
          <p className="mt-1 text-muted-foreground">
            Le script Python ou R reproduit exactement votre nettoyage depuis le fichier brut. Passez à une formule supérieure pour
            l&apos;exporter.
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setUpgrade(false)}>
              Fermer
            </Button>
            <Link href="/abonnement" className="inline-flex h-7 items-center rounded-lg bg-primary px-2.5 text-[0.8rem] font-medium text-primary-foreground hover:bg-primary/80">
              Voir les formules
            </Link>
          </div>
        </div>
      )}
    </>
  )
}
