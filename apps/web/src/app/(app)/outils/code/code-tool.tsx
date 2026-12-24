"use client"

import { useMemo, useState } from "react"

import { AiRequest } from "@/components/tools/ai-request"
import { CopyBlock } from "@/components/tools/copy-block"
import { RecipeBrowser } from "@/components/tools/recipe-browser"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { CODE_KINDS, type CodeKind } from "@/lib/tools/code"

const PLACEHOLDERS: Record<CodeKind, string> = {
  sql: "Exemple : clients sans commande depuis 6 mois, tables clients et commandes",
  regex: "Exemple : numéro de facture du type FA-2026-0042",
  vba: "Exemple : copier les lignes dont le statut est « Payé » dans une nouvelle feuille",
  apps_script: "Exemple : envoyer chaque lundi un résumé de la feuille Ventes",
}

/** Essai d'un motif simple, sur un texte court, dans le navigateur. */
function RegexTester({ pattern }: { pattern: string }) {
  const [text, setText] = useState("Contact : awa@exemple.com, +224 622 12 34 56, facture FAC-0042 du 05/03/2026, total 1 250 000,50 (payé).")
  const matches = useMemo(() => {
    try {
      return [...text.matchAll(new RegExp(pattern, "g"))].map((m) => m[0]).filter(Boolean).slice(0, 50)
    } catch {
      return null
    }
  }, [pattern, text])
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="regex-text">Texte d&apos;essai</Label>
      <Textarea id="regex-text" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-sm" aria-live="polite">
        {matches === null ? (
          <span className="text-destructive">Ce motif n&apos;est pas valide.</span>
        ) : matches.length ? (
          matches.map((m, i) => <mark key={i} className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[13px] text-foreground">{m}</mark>)
        ) : (
          <span className="text-muted-foreground">Rien ne correspond dans ce texte.</span>
        )}
      </div>
    </div>
  )
}

export function CodeTool() {
  const kinds = Object.entries(CODE_KINDS) as [CodeKind, (typeof CODE_KINDS)[CodeKind]][]
  return (
    <Tabs defaultValue="sql" className="gap-5">
      <TabsList className="h-auto! flex-wrap justify-start">
        {kinds.map(([k, v]) => (
          <TabsTrigger key={k} value={k}>{v.label}</TabsTrigger>
        ))}
      </TabsList>
      {kinds.map(([k, v]) => (
        <TabsContent key={k} value={k} className="space-y-6">
          <RecipeBrowser recipes={v.recipes}>
            {(code) => (
              <div className="space-y-4">
                <CopyBlock label={v.label} text={code} />
                {k === "regex" && <RegexTester pattern={code} />}
                <p className="text-sm text-muted-foreground">{v.help}</p>
              </div>
            )}
          </RecipeBrowser>
          <AiRequest kind={k} placeholder={PLACEHOLDERS[k]}>{(code) => <CopyBlock label={v.label} text={code} />}</AiRequest>
        </TabsContent>
      ))}
    </Tabs>
  )
}
