"use client"

import { useEffect, useState, useTransition } from "react"
import { toast } from "sonner"

import { FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { type ProjectAccess, loadProjectAccessAction, saveProjectAccessAction } from "./access-actions"

export function AccessDialog({ projectId, open, onOpenChange }: { projectId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Accès au projet</DialogTitle>
          <DialogDescription>Les administrateurs de l&apos;organisation voient toujours tous les projets.</DialogDescription>
        </DialogHeader>
        {open && <AccessForm projectId={projectId} close={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function AccessForm({ projectId, close }: { projectId: string; close: () => void }) {
  const [access, setAccess] = useState<ProjectAccess | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    void loadProjectAccessAction(projectId).then((res) => (res.ok ? setAccess(res.data!) : setError(res.error)))
  }, [projectId])

  if (!access) return error ? <FormAlert message={error} /> : <p className="text-sm text-muted-foreground">Chargement…</p>

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        start(async () => {
          const res = await saveProjectAccessAction(projectId, { visibility: access.visibility, members: access.people.filter((p) => p.member).map((p) => p.id) })
          if (!res.ok) return setError(res.error)
          toast.success(res.message)
          close()
        })
      }}
    >
      <FormAlert message={error} />
      {(
        [
          ["equipe", "Toute l'équipe", "Chaque membre de l'organisation voit ce projet, selon son rôle."],
          ["prive", "Projet privé", "Seules les personnes cochées ci-dessous, et les administrateurs."],
        ] as const
      ).map(([value, title, text]) => (
        <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-checked:border-primary">
          <input type="radio" name="visibility" className="mt-1 accent-primary" checked={access.visibility === value} onChange={() => setAccess({ ...access, visibility: value })} />
          <span className="text-sm">
            <span className="font-medium">{title}</span>
            <span className="block text-muted-foreground">{text}</span>
          </span>
        </label>
      ))}
      {access.visibility === "prive" && (
        <ul className="max-h-60 overflow-y-auto rounded-lg border p-1">
          {access.people.map((p) => (
            <li key={p.id}>
              <label className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  disabled={Boolean(p.always)}
                  checked={Boolean(p.always) || p.member}
                  onChange={(e) => setAccess({ ...access, people: access.people.map((x) => (x.id === p.id ? { ...x, member: e.target.checked } : x)) })}
                />
                {p.name}
                {p.always && <span className="ml-auto text-xs text-muted-foreground">{p.always}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
      <DialogFooter>
        <SubmitButton pending={pending}>Enregistrer</SubmitButton>
      </DialogFooter>
    </form>
  )
}
