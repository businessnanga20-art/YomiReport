"use client"

import { usePathname, useRouter } from "next/navigation"
import { useEffect } from "react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { useActionForm } from "@/lib/use-action-form"
import { DOMAINS, projectSchema } from "@/lib/validation"
import { createProjectAction, updateProjectAction } from "./actions"

export type ProjectFormValues = { id?: string; name: string; description: string; domain: string }

export function ProjectDialog({
  open,
  onOpenChange,
  project,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  project?: ProjectFormValues
}) {
  const editing = Boolean(project?.id)
  const { form, onSubmit, pending, formError, setFormError } = useActionForm({
    schema: projectSchema,
    defaultValues: {
      name: project?.name ?? "",
      description: project?.description ?? "",
      domain: project?.domain ?? "autre",
    },
    action: (values) => (editing ? updateProjectAction(project!.id!, values) : createProjectAction(values)),
    onSuccess: ({ message }) => {
      if (message) toast.success(message)
      onOpenChange(false)
    },
  })
  const { errors } = form.formState

  useEffect(() => {
    if (open) {
      form.reset({
        name: project?.name ?? "",
        description: project?.description ?? "",
        domain: project?.domain ?? "autre",
      })
      setFormError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier le projet" : "Nouveau projet"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Renommez le projet ou changez son domaine."
              : "Un projet regroupe vos fichiers, audits, tableaux de bord et rapports sur un même sujet."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormAlert message={formError} />
          <Field id="project-name" label="Nom du projet" error={errors.name?.message}>
            <Input
              id="project-name"
              className="h-9"
              placeholder="Ventes 2026"
              autoFocus
              aria-invalid={Boolean(errors.name)}
              {...form.register("name")}
            />
          </Field>
          <Field
            id="project-domain"
            label="Domaine"
            error={errors.domain?.message}
            hint="Il oriente les contrôles, les indicateurs proposés et l'assistant."
          >
            <NativeSelect id="project-domain" className="[&_select]:h-9" {...form.register("domain")}>
              {DOMAINS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="project-description" label="Description (facultatif)" error={errors.description?.message}>
            <Textarea
              id="project-description"
              rows={3}
              placeholder="Suivi mensuel des ventes des agences de Conakry et Kindia."
              {...form.register("description")}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-9" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <SubmitButton pending={pending}>{editing ? "Enregistrer" : "Créer le projet"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Bouton « Créer un projet » ; s'ouvre aussi avec ?nouveau=1 dans l'adresse. */
export function NewProjectButton({
  autoOpen,
  className,
  children,
}: {
  autoOpen?: boolean
  className?: string
  children: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const open = Boolean(autoOpen)
  const setOpen = (value: boolean) => router.replace(value ? `${pathname}?nouveau=1` : pathname, { scroll: false })

  return (
    <>
      <Button className={className ?? "h-9 px-3.5"} onClick={() => setOpen(true)}>
        {children}
      </Button>
      <ProjectDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
