"use client"

import { useState } from "react"

import { AiRequest } from "@/components/tools/ai-request"
import { CopyBlock } from "@/components/tools/copy-block"
import { RecipeBrowser } from "@/components/tools/recipe-browser"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { FORMULA_RECIPES, explainFormula, toFrench } from "@/lib/tools/formulas"

function Both({ formula }: { formula: string }) {
  return (
    <div className="space-y-3">
      <CopyBlock label="Excel en français" text={toFrench(formula)} />
      <CopyBlock label="Google Sheets et Excel en anglais" text={formula} />
    </div>
  )
}

function Explain() {
  const [text, setText] = useState("")
  const result = text.trim() ? explainFormula(text) : null
  return (
    <div className="space-y-5 rounded-xl border bg-card p-5 shadow-soft">
      <div className="grid gap-1.5">
        <Label htmlFor="formula">Collez une formule, en français ou en anglais</Label>
        <Textarea id="formula" rows={3} className="font-mono text-[13px]" placeholder='=SI(NB.SI(A:A;A2)>1;"Doublon";"")' value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {result && !result.ok && <p role="alert" className="text-sm text-destructive">{result.error}</p>}
      {result?.ok && (
        <ol className="space-y-3">
          {result.steps.map((s, i) => (
            <li key={i} className="border-l-2 border-primary/30 pl-4" style={{ marginLeft: Math.min(s.depth, 6) * 16 }}>
              <p className="text-sm">
                <span className="font-mono font-semibold text-primary">{s.name}</span>{" "}
                {s.role ? `: ${s.role}.` : ": fonction non répertoriée ici."}
              </p>
              {s.args.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground">
                  {s.args.map((a, j) => (
                    <li key={j}>
                      Élément {j + 1} : <code className="font-mono text-[13px] text-foreground">{a || "(vide)"}</code>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function FormulaTool() {
  return (
    <Tabs defaultValue="create" className="gap-5">
      <TabsList>
        <TabsTrigger value="create">Créer une formule</TabsTrigger>
        <TabsTrigger value="explain">Expliquer une formule</TabsTrigger>
      </TabsList>
      <TabsContent value="create" className="space-y-6">
        <RecipeBrowser recipes={FORMULA_RECIPES}>{(formula) => <Both formula={formula} />}</RecipeBrowser>
        <AiRequest kind="formule" placeholder="Exemple : moyenne de la colonne D quand la ville est Kindia et la quantité dépasse 50">
          {(code) => <Both formula={code} />}
        </AiRequest>
      </TabsContent>
      <TabsContent value="explain">
        <Explain />
      </TabsContent>
    </Tabs>
  )
}
