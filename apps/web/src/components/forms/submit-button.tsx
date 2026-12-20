import { Loader2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function SubmitButton({
  pending,
  children,
  pendingLabel,
  className,
  variant,
  disabled,
}: {
  pending: boolean
  children: React.ReactNode
  pendingLabel?: string
  className?: string
  variant?: React.ComponentProps<typeof Button>["variant"]
  disabled?: boolean
}) {
  return (
    <Button
      type="submit"
      variant={variant}
      disabled={pending || disabled}
      aria-busy={pending}
      className={cn("h-9 px-3.5", className)}
    >
      {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
      {pending ? (pendingLabel ?? "Enregistrement…") : children}
    </Button>
  )
}
