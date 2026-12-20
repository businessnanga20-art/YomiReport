"use client"

import Link from "next/link"
import { useRef, useState, useTransition } from "react"
import { ImageIcon, Loader2Icon, LockIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { toast } from "sonner"

import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { removeLogoAction, uploadLogoAction } from "./actions"

export function BrandingCard({ logoUrl, allowed, orgName }: { logoUrl: string | null; allowed: boolean; orgName: string }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, startTransition] = useTransition()
  const [preview, setPreview] = useState<string | null>(null)

  const onFile = (file: File | undefined) => {
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      toast.error("L'image dépasse 2 Mo.")
      return
    }
    setPreview(URL.createObjectURL(file))
    const data = new FormData()
    data.set("logo", file)
    startTransition(async () => {
      const result = await uploadLogoAction(data)
      if (result.ok) toast.success(result.message)
      else {
        toast.error(result.error)
        setPreview(null)
      }
      if (inputRef.current) inputRef.current.value = ""
    })
  }

  const shown = preview ?? logoUrl

  return (
    <Card>
      <CardHeader>
        <CardTitle>Logo</CardTitle>
        <CardDescription>PNG, JPEG ou WebP, 2 Mo maximum. Idéalement carré, sur fond transparent.</CardDescription>
      </CardHeader>
      <CardContent className="mt-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border bg-surface-2">
            {shown ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shown} alt={`Logo de ${orgName}`} className="size-full object-contain p-2" />
            ) : (
              <ImageIcon className="size-6 text-muted-foreground" aria-hidden />
            )}
          </div>
          {allowed ? (
            <div className="flex flex-wrap gap-2">
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                id="logo-input"
                onChange={(e) => onFile(e.target.files?.[0])}
              />
              <Button variant="outline" className="h-9" disabled={pending} onClick={() => inputRef.current?.click()}>
                {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <UploadIcon data-icon="inline-start" />}
                {logoUrl ? "Remplacer" : "Téléverser un logo"}
              </Button>
              {logoUrl && (
                <Button
                  variant="ghost"
                  className="h-9 text-destructive"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const r = await removeLogoAction()
                      if (r.ok) {
                        setPreview(null)
                        toast.success(r.message)
                      } else toast.error(r.error)
                    })
                  }
                >
                  <Trash2Icon data-icon="inline-start" />
                  Retirer
                </Button>
              )}
            </div>
          ) : (
            <div className="flex max-w-md items-start gap-2 text-sm text-muted-foreground">
              <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>
                Le logo et la couleur personnalisés sont inclus dans les formules Pro et Équipe.{" "}
                <Link href="/abonnement" className={cn(buttonVariants({ variant: "link" }), "h-auto p-0")}>
                  Voir les formules
                </Link>
              </p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
