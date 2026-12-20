"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState, useTransition } from "react"
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ClipboardListIcon,
  LinkIcon,
  Loader2Icon,
  PlusIcon,
  SearchIcon,
  ServerIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { JobProgress } from "@/components/jobs/job-progress"
import { useJobs } from "@/components/jobs/use-jobs"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { formatNumber, formatRelative } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  type KoboConnection,
  type KoboForm,
  type KoboRecipe,
  connectKoboAction,
  deleteKoboConnectionAction,
  getKoboContextAction,
  listKoboFormsAction,
  refreshProjectAction,
  startKoboImportAction,
} from "./kobo-actions"
import { KoboSyncSummary } from "./kobo-sync-summary"

type Step = "loading" | "upgrade" | "connect" | "forms" | "importing" | "error"

const SERVERS = [
  { value: "https://kf.kobotoolbox.org", label: "KoboToolbox — serveur mondial (kf.kobotoolbox.org)" },
  { value: "https://eu.kobotoolbox.org", label: "KoboToolbox — serveur européen (eu.kobotoolbox.org)" },
  { value: "custom", label: "Serveur personnalisé…" },
]

function serverLabel(url: string) {
  return url.replace(/^https:\/\//, "")
}

export function KoboImportDialog({ projectId, disabled }: { projectId: string; disabled?: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>("loading")
  const [error, setError] = useState<string | null>(null)
  const [connections, setConnections] = useState<KoboConnection[]>([])
  const [recipes, setRecipes] = useState<KoboRecipe[]>([])
  const [importedUids, setImportedUids] = useState<string[]>([])
  const [newConnection, setNewConnection] = useState(false)
  const [server, setServer] = useState(SERVERS[0].value)
  const [customUrl, setCustomUrl] = useState("")
  const [token, setToken] = useState("")
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [connectionId, setConnectionId] = useState<string | null>(null)
  const [forms, setForms] = useState<KoboForm[] | null>(null)
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState<string | null>(null)
  const [recipeId, setRecipeId] = useState("")
  const [jobId, setJobId] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const { jobs, done } = useJobs(jobId ? [jobId] : [])
  const job = jobId ? jobs[jobId] : undefined

  const load = () => {
    setStep("loading")
    setError(null)
    startTransition(async () => {
      const res = await getKoboContextAction(projectId)
      if (!res.ok || !res.data) {
        setError(res.ok ? null : res.error)
        setStep("error")
        return
      }
      if (!res.data.enabled) {
        setStep("upgrade")
        return
      }
      setConnections(res.data.connections)
      setRecipes(res.data.recipes)
      setImportedUids(res.data.importedUids)
      setNewConnection(res.data.connections.length === 0)
      setStep("connect")
    })
  }

  const openDialog = () => {
    setOpen(true)
    setToken("")
    setForms(null)
    setSelected(null)
    setRecipeId("")
    setJobId(null)
    setSearch("")
    setFieldErrors({})
    load()
  }

  const close = (next: boolean) => {
    if (next) return
    setOpen(false)
    setToken("")
    if (jobId) {
      void refreshProjectAction(projectId)
      router.refresh()
    }
  }

  const pickConnection = (id: string) => {
    setConnectionId(id)
    setForms(null)
    setSelected(null)
    setError(null)
    setStep("forms")
    startTransition(async () => {
      const res = await listKoboFormsAction(projectId, id)
      if (!res.ok) {
        setError(res.error)
        setForms([])
        return
      }
      setForms(res.data?.forms ?? [])
    })
  }

  const connect = () => {
    setError(null)
    setFieldErrors({})
    const serverUrl = server === "custom" ? customUrl : server
    if (server === "custom" && !/^https:\/\//i.test(customUrl.trim())) {
      setFieldErrors({ serverUrl: "L'adresse doit commencer par https://" })
      return
    }
    startTransition(async () => {
      const res = await connectKoboAction(projectId, { serverUrl, token })
      setToken("")
      if (!res.ok) {
        setError(res.error)
        setFieldErrors(res.fieldErrors ?? {})
        return
      }
      const { connection, forms: list } = res.data!
      setConnections((prev) => [connection, ...prev.filter((c) => c.id !== connection.id)])
      setConnectionId(connection.id)
      setForms(list)
      setNewConnection(false)
      setStep("forms")
      toast.success("Compte KoboToolbox connecté.")
    })
  }

  const removeConnection = (id: string) => {
    if (!window.confirm("Supprimer cette connexion ? Les jeux de données déjà importés sont conservés, mais ne pourront plus être mis à jour.")) return
    startTransition(async () => {
      const res = await deleteKoboConnectionAction(projectId, id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setConnections((prev) => {
        const next = prev.filter((c) => c.id !== id)
        if (next.length === 0) setNewConnection(true)
        return next
      })
      toast.success("Connexion supprimée.")
    })
  }

  const selectedForm = forms?.find((f) => f.uid === selected) ?? null

  const startImport = () => {
    if (!selectedForm || !connectionId) return
    setError(null)
    startTransition(async () => {
      const res = await startKoboImportAction(projectId, {
        connectionId,
        assetUid: selectedForm.uid,
        formName: selectedForm.name,
        recipeId: recipeId || null,
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setJobId(res.data!.jobId)
      setStep("importing")
    })
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (forms ?? []).filter((f) => !q || f.name.toLowerCase().includes(q))
  }, [forms, search])

  return (
    <>
      <Button variant="outline" className="h-9 px-3.5" disabled={disabled} onClick={openDialog}>
        <ClipboardListIcon data-icon="inline-start" />
        Importer depuis KoboToolbox
      </Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="max-h-[92vh] overflow-x-hidden overflow-y-auto sm:max-w-2xl [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle>Importer depuis KoboToolbox</DialogTitle>
            <DialogDescription>
              Importez les réponses d&apos;un formulaire avec les libellés des questions et des choix. Chaque groupe répété devient un jeu de données lié par
              l&apos;identifiant de soumission.
            </DialogDescription>
          </DialogHeader>

          {step === "loading" && (
            <div className="space-y-3" aria-busy>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-2/3" />
            </div>
          )}

          {step === "error" && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-2">
                <p>{error ?? "Impossible de charger les informations KoboToolbox."}</p>
                <Button size="sm" variant="outline" onClick={load}>
                  Réessayer
                </Button>
              </div>
            </div>
          )}

          {step === "upgrade" && (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4">
              <p className="font-medium">La connexion KoboToolbox n&apos;est pas incluse dans votre formule.</p>
              <p className="text-muted-foreground">
                En attendant, vous pouvez exporter vos réponses depuis Kobo au format Excel et les
                importer comme fichier, ou passer à une formule supérieure.
              </p>
              <Link
                href="/abonnement"
                className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/80"
              >
                Voir les formules
              </Link>
            </div>
          )}

          {step === "connect" && (
            <div className="space-y-5">
              {connections.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-medium">Comptes connectés</h3>
                  <ul className="divide-y rounded-lg border">
                    {connections.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 p-3">
                        <ServerIcon className="size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{c.username ?? "Compte KoboToolbox"}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {serverLabel(c.server_url)}
                            {c.last_used_at ? ` · utilisé ${formatRelative(c.last_used_at)}` : ""}
                          </p>
                        </div>
                        <Button size="sm" onClick={() => pickConnection(c.id)} disabled={pending}>
                          Choisir un formulaire
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="Supprimer la connexion"
                          onClick={() => removeConnection(c.id)}
                          disabled={pending}
                        >
                          <Trash2Icon />
                        </Button>
                      </li>
                    ))}
                  </ul>
                  {!newConnection && (
                    <Button variant="ghost" size="sm" onClick={() => setNewConnection(true)}>
                      <PlusIcon data-icon="inline-start" />
                      Connecter un autre compte
                    </Button>
                  )}
                </section>
              )}

              {newConnection && (
                <section className="space-y-4">
                  <h3 className="text-sm font-medium">Nouvelle connexion</h3>
                  <div className="space-y-1.5">
                    <Label htmlFor="kobo-server">Serveur</Label>
                    <NativeSelect id="kobo-server" value={server} onChange={(e) => setServer(e.target.value)}>
                      {SERVERS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </NativeSelect>
                    {server === "custom" && (
                      <Input
                        className="mt-2"
                        placeholder="https://kobo.mon-organisation.org"
                        value={customUrl}
                        onChange={(e) => setCustomUrl(e.target.value)}
                        aria-invalid={Boolean(fieldErrors.serverUrl)}
                        inputMode="url"
                      />
                    )}
                    {fieldErrors.serverUrl && <p className="text-xs text-destructive">{fieldErrors.serverUrl}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="kobo-token">Jeton d&apos;API</Label>
                    <Input
                      id="kobo-token"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.token)}
                      placeholder="Collez ici votre jeton d'API Kobo"
                    />
                    {fieldErrors.token ? (
                      <p className="text-xs text-destructive">{fieldErrors.token}</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Dans KoboToolbox : menu de votre compte → « Paramètres du compte » → « Sécurité » → « Jeton d&apos;API ». Le jeton est chiffré avant
                        d&apos;être enregistré et n&apos;est jamais affiché.
                      </p>
                    )}
                  </div>
                </section>
              )}
            </div>
          )}

          {step === "forms" && (
            <div className="space-y-4">
              {forms === null ? (
                <div className="space-y-2" aria-busy>
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Loader2Icon className="size-4 animate-spin" />
                    Chargement des formulaires…
                  </p>
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : forms.length === 0 ? (
                !error && (
                  <div className="rounded-lg border border-dashed p-6 text-center">
                    <p className="font-medium">Aucun formulaire déployé</p>
                    <p className="mt-1 text-muted-foreground">Ce compte n&apos;a encore aucun formulaire déployé. Déployez-le dans KoboToolbox, puis réessayez.</p>
                  </div>
                )
              ) : (
                <>
                  <div className="relative">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input className="pl-8" placeholder="Rechercher un formulaire" value={search} onChange={(e) => setSearch(e.target.value)} />
                  </div>
                  <ul className="max-h-72 space-y-1.5 overflow-y-auto" role="radiogroup" aria-label="Formulaires">
                    {filtered.map((f) => {
                      const already = importedUids.includes(f.uid)
                      return (
                        <li key={f.uid}>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={selected === f.uid}
                            disabled={already}
                            onClick={() => setSelected(f.uid)}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-60",
                              selected === f.uid && "border-primary bg-primary/5 ring-1 ring-primary"
                            )}
                          >
                            <ClipboardListIcon className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{f.name}</span>
                              <span className="block text-xs text-muted-foreground tabular-nums">
                                {formatNumber(f.submission_count)} réponse{f.submission_count > 1 ? "s" : ""}
                                {f.date_modified ? ` · modifié ${formatRelative(f.date_modified)}` : ""}
                              </span>
                            </span>
                            {already ? (
                              <Badge variant="outline">Déjà importé</Badge>
                            ) : !f.active ? (
                              <Badge variant="outline">Archivé</Badge>
                            ) : null}
                          </button>
                        </li>
                      )
                    })}
                    {filtered.length === 0 && <li className="p-3 text-center text-muted-foreground">Aucun formulaire ne correspond à cette recherche.</li>}
                  </ul>
                  <div className="space-y-1.5">
                    <Label htmlFor="kobo-recipe">Recette rejouée à chaque mise à jour (facultatif)</Label>
                    <NativeSelect id="kobo-recipe" value={recipeId} onChange={(e) => setRecipeId(e.target.value)} disabled={recipes.length === 0}>
                      <option value="">{recipes.length === 0 ? "Aucune recette enregistrée dans ce projet" : "Aucune recette"}</option>
                      {recipes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </NativeSelect>
                    <p className="text-xs text-muted-foreground">
                      La recette s&apos;applique à la table principale ; vous pourrez en choisir une pour chaque table depuis « Mettre à jour ».
                    </p>
                  </div>
                </>
              )}
            </div>
          )}

          {step === "importing" && (
            <div className="space-y-4">
              <JobProgress job={job} label={selectedForm?.name ?? "Import KoboToolbox"} />
              {done && job?.status === "termine" && (
                <div className="space-y-3">
                  <p className="flex items-center gap-2 font-medium text-success">
                    <CheckCircle2Icon className="size-4" />
                    Import terminé. L&apos;audit de qualité démarre automatiquement.
                  </p>
                  <KoboSyncSummary result={job.payload.result} />
                </div>
              )}
            </div>
          )}

          {error && step !== "error" && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          {(step === "connect" || step === "forms" || step === "importing") && (
            <DialogFooter>
              {step === "connect" && newConnection && (
                <Button onClick={connect} disabled={pending || !token.trim()}>
                  {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <LinkIcon data-icon="inline-start" />}
                  {pending ? "Vérification…" : "Connecter"}
                </Button>
              )}
              {step === "forms" && (
                <>
                  <Button variant="outline" onClick={() => { setError(null); setStep("connect") }} disabled={pending}>
                    Retour
                  </Button>
                  <Button onClick={startImport} disabled={pending || !selectedForm}>
                    {pending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                    Importer ce formulaire
                  </Button>
                </>
              )}
              {step === "importing" && (
                <Button onClick={() => close(false)} variant={done ? "default" : "outline"}>
                  {done ? "Fermer" : "Continuer en arrière-plan"}
                </Button>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
