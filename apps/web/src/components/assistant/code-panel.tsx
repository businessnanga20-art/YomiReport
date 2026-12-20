"use client"

import { useState } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** Code de l'analyse (Python et SQL), avec copie dans le presse-papiers. */
export function CodePanel({ code }: { code: { python: string; sql: string } }) {
  const [lang, setLang] = useState<"python" | "sql">("python")
  const [copied, setCopied] = useState(false)
  const text = lang === "python" ? code.python : code.sql

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("Copie impossible : sélectionnez le code puis copiez-le manuellement.")
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border bg-surface-2">
      <div className="flex items-center justify-between gap-2 border-b px-2 py-1.5">
        <div role="tablist" aria-label="Langage" className="flex gap-1">
          {(["python", "sql"] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="tab"
              aria-selected={lang === l}
              onClick={() => setLang(l)}
              className={cn(
                "rounded-md px-2 py-1 text-xs font-medium transition-colors",
                lang === l ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {l === "python" ? "Python (pandas)" : "SQL (DuckDB)"}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="xs" onClick={copy} aria-label="Copier le code">
          {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
          {copied ? "Copié" : "Copier"}
        </Button>
      </div>
      <pre className="max-h-80 overflow-auto p-3 font-mono text-xs leading-relaxed">
        <code>{text}</code>
      </pre>
    </div>
  )
}
