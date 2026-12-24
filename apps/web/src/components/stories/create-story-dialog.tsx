"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { Loader2Icon, PlusIcon } from "lucide-react"

import { createStoryAction } from "@/app/(app)/projets/[projectId]/recits/actions"
import { Field, FormAlert } from "@/components/forms/field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"

type Option = { id: string; name: string }

export function CreateStoryDialog({ projectId, datasets, dashboards }: { projectId: string; datasets: Option[]; dashboards: Option[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [source, setSource] = useState(datasets[0] ? `discoveries:${datasets[0].id}` : "blank:")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const [mode, id] = source.split(":")
    start(async () => {
      const res = await createStoryAction(projectId, { title, mode, source_id: id || null })
      if (!res.ok || !res.data) return setError(res.ok ? "Le récit n'a pas pu être créé." : res.error)
      router.push(`/projets/${projectId}/recits/${res.data.id}`)
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className="h-9" />}>
        <PlusIcon data-icon="inline-start" />
        Nouveau récit
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Nouveau récit</DialogTitle>
            <DialogDescription>Un premier brouillon est rédigé à partir de vos chiffres ; vous modifiez ensuite chaque chapitre.</DialogDescription>
          </DialogHeader>
          <FormAlert message={error} />
          <Field id="ns-title" label="Titre">
            <Input id="ns-title" className="h-9" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Une année de ventes" />
          </Field>
          <Field id="ns-source" label="Partir de">
            <NativeSelect id="ns-source" className="[&_select]:h-9" value={source} onChange={(e) => setSource(e.target.value)}>
              {datasets.map((d) => (
                <option key={d.id} value={`discoveries:${d.id}`}>
                  Découvertes sur « {d.name} »
                </option>
              ))}
              {dashboards.map((d) => (
                <option key={d.id} value={`dashboard:${d.id}`}>
                  Tableau de bord « {d.name} »
                </option>
              ))}
              <option value="blank:">Une page blanche</option>
            </NativeSelect>
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              {pending ? "Rédaction du brouillon…" : "Créer le récit"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
