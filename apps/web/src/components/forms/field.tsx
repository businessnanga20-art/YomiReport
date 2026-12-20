import { AlertCircleIcon } from "lucide-react"

import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

/** Champ de formulaire : libellé, aide, message d'erreur (en français). */
export function Field({
  id,
  label,
  hint,
  error,
  className,
  labelAction,
  children,
}: {
  id: string
  label: string
  hint?: React.ReactNode
  error?: string
  className?: string
  labelAction?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {labelAction}
      </div>
      {children}
      {error ? (
        <p id={`${id}-erreur`} role="alert" className="text-[12.5px] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12.5px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

/** Bandeau d'erreur général d'un formulaire. */
export function FormAlert({
  message,
  tone = "error",
}: {
  message?: string | null
  tone?: "error" | "success" | "info"
}) {
  if (!message) return null
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm",
        tone === "error" && "border-destructive/25 bg-destructive/5 text-destructive",
        tone === "success" && "border-success/25 bg-success/10 text-success",
        tone === "info" && "border-primary/20 bg-primary/5 text-foreground"
      )}
    >
      <AlertCircleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
  )
}
