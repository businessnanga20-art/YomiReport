"use client"

import { useEffect, useState } from "react"

import { initials } from "@/components/app-shell/shell-context"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { usePolling } from "@/lib/use-polling"

/** Autres membres en train de consulter le projet. */
export function Presence({ projectId }: { projectId: string }) {
  const [people, setPeople] = useState<{ id: string; name: string }[]>([])
  const tick = usePolling(60_000)
  useEffect(() => {
    const ctl = new AbortController()
    fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId }), signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : { people: [] }))
      .then((d) => setPeople(d.people))
      .catch(() => {})
    return () => ctl.abort()
  }, [projectId, tick])
  return (
    <div className="flex -space-x-1.5" aria-label="Personnes présentes sur ce projet">
      {people.slice(0, 5).map((p) => (
        <Tooltip key={p.id}>
          <TooltipTrigger render={<span className="flex size-8 items-center justify-center rounded-full border-2 border-background bg-primary/10 text-xs font-medium text-primary" />}>{initials(p.name)}</TooltipTrigger>
          <TooltipContent>{p.name} consulte ce projet</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}
