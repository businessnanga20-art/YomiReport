"use client"

import { useState } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

/** Résultat à copier (formule ou code). */
export function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("Copie impossible : sélectionnez le texte puis copiez-le manuellement.")
    }
  }
  return (
    <div className="overflow-hidden rounded-lg border bg-surface-2">
      <div className="flex items-center justify-between gap-2 border-b py-1.5 pr-2 pl-3">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Button variant="ghost" size="xs" onClick={copy} aria-label={`Copier : ${label}`}>
          {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
          {copied ? "Copié" : "Copier"}
        </Button>
      </div>
      <pre className="max-h-96 overflow-auto p-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
        <code>{text}</code>
      </pre>
    </div>
  )
}
