"use client"

import { useState, useTransition } from "react"
import { ArchiveIcon, ArchiveRestoreIcon, MoreHorizontalIcon, PencilIcon, Trash2Icon, UsersIcon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import type { Role } from "@/lib/roles"
import { deleteProjectAction, setProjectArchivedAction } from "./actions"
import { AccessDialog } from "./access-dialog"
import { ProjectDialog, type ProjectFormValues } from "./project-dialog"

export function ProjectMenu({
  project,
  archived,
  role,
}: {
  project: Required<ProjectFormValues>
  archived: boolean
  role: Role
}) {
  const [editOpen, setEditOpen] = useState(false)
  const [accessOpen, setAccessOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const toggleArchive = () =>
    startTransition(async () => {
      const result = await setProjectArchivedAction(project.id, !archived)
      if (result.ok) toast.success(result.message)
      else toast.error(result.error)
    })

  const remove = () =>
    startTransition(async () => {
      setError(null)
      const result = await deleteProjectAction(project.id, confirm)
      if (result && !result.ok) setError(result.error)
    })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Actions du projet ${project.name}`} />}
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={() => setEditOpen(true)}>
            <PencilIcon />
            Renommer / modifier
          </DropdownMenuItem>
          {!archived && (
            <DropdownMenuItem onClick={() => setAccessOpen(true)}>
              <UsersIcon />
              Accès…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={toggleArchive} disabled={pending}>
            {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            {archived ? "Restaurer" : "Archiver"}
          </DropdownMenuItem>
          {role === "org_admin" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                <Trash2Icon />
                Supprimer…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <AccessDialog projectId={project.id!} open={accessOpen} onOpenChange={setAccessOpen} />
      <ProjectDialog open={editOpen} onOpenChange={setEditOpen} project={project} />

      <Dialog
        open={deleteOpen}
        onOpenChange={(o) => {
          setDeleteOpen(o)
          setConfirm("")
          setError(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer définitivement le projet ?</DialogTitle>
            <DialogDescription>
              Les fichiers, versions, audits, tableaux de bord et rapports de « {project.name} » seront supprimés.
              Cette action est irréversible. Pour simplement le ranger, préférez « Archiver ».
            </DialogDescription>
          </DialogHeader>
          <FormAlert message={error} />
          <Field id="confirm-delete" label={`Saisissez « ${project.name} » pour confirmer`}>
            <Input id="confirm-delete" className="h-9" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" className="h-9" onClick={() => setDeleteOpen(false)}>
              Annuler
            </Button>
            <Button
              variant="destructive"
              className="h-9"
              disabled={pending || confirm.trim() !== project.name.trim()}
              onClick={remove}
            >
              Supprimer le projet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
