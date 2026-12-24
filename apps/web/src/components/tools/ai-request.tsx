"use client"

import { useState, useTransition } from "react"
import { Loader2Icon, SparklesIcon } from "lucide-react"

import { generateCodeAction } from "@/app/(app)/outils/actions"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { CodeKind } from "@/lib/tools/code"

/** Demande libre à l'IA, quand aucun modèle ne convient. */
export function AiRequest({ kind, placeholder, children }: { kind: CodeKind | "formule"; placeholder: string; children: (code: string) => React.ReactNode }) {
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ code: string; explanation: string } | null>(null)
  const [pending, start] = useTransition()

  const submit = () =>
    start(async () => {
      setError(null)
      const r = await generateCodeAction({ kind, request: text })
      if (r.ok) setResult(r.data!)
      else {
        setResult(null)
        setError(r.error)
      }
    })

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 shadow-soft">
      <div className="grid gap-1.5">
        <Label htmlFor="ai-request">Décrivez un autre besoin avec vos mots</Label>
        <Textarea id="ai-request" rows={3} maxLength={2000} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="text-xs text-muted-foreground">Compte pour une question à l&apos;assistant. N&apos;écrivez aucune donnée personnelle.</p>
      </div>
      <Button size="lg" variant="outline" disabled={pending || text.trim().length < 5} onClick={submit}>
        {pending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SparklesIcon data-icon="inline-start" />}
        {pending ? "Rédaction…" : "Demander à l'IA"}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (
        <div className="space-y-3">
          {children(result.code)}
          <p className="text-sm text-muted-foreground">{result.explanation} Vérifiez toujours le résultat sur quelques lignes.</p>
        </div>
      )}
    </section>
  )
}
