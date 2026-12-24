"use client"

import { XIcon } from "lucide-react"

import { NativeSelect } from "@/components/ui/native-select"
import { MAX_SPECIALISTS } from "@/lib/agent-templates"

type Option = { id: string; name: string }

/** Agent principal, puis jusqu'à quatre agents d'appui. */
export function AgentPicker({ id, agents, value, onChange }: { id?: string; agents: Option[]; value: string[]; onChange: (ids: string[]) => void }) {
  const [lead = "", ...others] = value
  const free = agents.filter((a) => !value.includes(a.id))
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <NativeSelect
        id={id}
        aria-label="Agent principal"
        className="w-56 max-w-full [&_select]:h-9"
        value={lead}
        onChange={(e) => onChange(e.target.value ? [e.target.value, ...others.filter((o) => o !== e.target.value)] : [])}
      >
        <option value="">Assistant général</option>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </NativeSelect>
      {others.map((o) => {
        const name = agents.find((a) => a.id === o)?.name ?? "Agent supprimé"
        return (
          <span key={o} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-card py-1 pr-1 pl-3 text-xs">
            <span className="truncate">Appui : {name}</span>
            <button type="button" className="rounded-full p-0.5 hover:bg-muted" aria-label={`Retirer ${name}`} onClick={() => onChange(value.filter((v) => v !== o))}>
              <XIcon className="size-3.5" />
            </button>
          </span>
        )
      })}
      {lead && free.length > 0 && others.length < MAX_SPECIALISTS && (
        <NativeSelect aria-label="Ajouter un agent d'appui" className="w-48 max-w-full [&_select]:h-9" value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">Ajouter un appui…</option>
          {free.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </NativeSelect>
      )}
    </div>
  )
}
