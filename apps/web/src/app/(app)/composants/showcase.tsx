"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import {
  ArrowUpRightIcon,
  CalendarIcon,
  DatabaseIcon,
  HashIcon,
  InboxIcon,
  TypeIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatCurrency, formatDate, formatNumber, formatPercent } from "@/lib/format"

const COLORS = [
  { token: "--background", cls: "bg-background" },
  { token: "--surface", cls: "bg-surface" },
  { token: "--surface-2", cls: "bg-surface-2" },
  { token: "--border", cls: "bg-border" },
  { token: "--primary", cls: "bg-primary" },
  { token: "--accent", cls: "bg-brand-accent" },
  { token: "--severity-blocking", cls: "bg-severity-blocking" },
  { token: "--severity-major", cls: "bg-severity-major" },
  { token: "--severity-minor", cls: "bg-severity-minor" },
  { token: "--success", cls: "bg-success" },
]

const CHART = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5", "bg-chart-6", "bg-chart-7", "bg-chart-8"]

const PROGRESS_STEPS = [
  "Lecture du fichier…",
  "Profilage des colonnes…",
  "Détection des doublons…",
  "Calcul du score…",
  "Terminé",
]

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold tracking-tight text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}

function ProgressDemo() {
  const [value, setValue] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setValue((v) => (v >= 100 ? 0 : v + 4)), 220)
    return () => clearInterval(id)
  }, [])
  const step = Math.min(PROGRESS_STEPS.length - 1, Math.floor(value / 25))
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm">
        <span>{PROGRESS_STEPS[step]}</span>
        <span className="tabular text-muted-foreground">{value} %</span>
      </div>
      <Progress value={value} />
    </div>
  )
}

export function Showcase() {
  return (
    <div className="space-y-12">
      <Block title="Couleurs (tokens clair / sombre)">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {COLORS.map((c) => (
            <div key={c.token} className="overflow-hidden rounded-xl border bg-card">
              <div className={`h-14 ${c.cls}`} />
              <p className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{c.token}</p>
            </div>
          ))}
        </div>
        <div className="flex h-8 overflow-hidden rounded-lg">
          {CHART.map((c) => (
            <div key={c} className={`flex-1 ${c}`} />
          ))}
        </div>
      </Block>

      <Block title="Typographie et formats français">
        <Card>
          <CardContent className="space-y-3">
            <p className="text-[32px] leading-tight font-semibold tracking-tight">Titre 32 — Inter</p>
            <p className="text-2xl font-semibold tracking-tight">Titre 24</p>
            <p className="text-xl font-semibold">Titre 20</p>
            <p className="text-base">Texte 16 — la qualité de vos données, expliquée simplement.</p>
            <p className="text-sm text-muted-foreground">Texte 14 secondaire</p>
            <p className="font-mono text-[13px]">JetBrains Mono — TYP-03 · id_client · 00123</p>
            <div className="tabular flex flex-wrap gap-x-6 gap-y-1 pt-2 text-sm">
              <span>{formatNumber(1250000)}</span>
              <span>{formatPercent(0.125)}</span>
              <span>{formatDate("2026-12-14")}</span>
              <span>{formatCurrency(4820000000)}</span>
            </div>
          </CardContent>
        </Card>
      </Block>

      <Block title="Boutons, champs et badges">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Appliquer</Button>
          <Button variant="secondary">Modifier les paramètres</Button>
          <Button variant="outline">Ignorer</Button>
          <Button variant="ghost">Annuler</Button>
          <Button variant="destructive">Supprimer</Button>
          <Button disabled>Désactivé</Button>
        </div>
        <div className="grid max-w-md gap-2">
          <Label htmlFor="demo-name">Nom du projet</Label>
          <Input id="demo-name" placeholder="Ex. Ventes 2026" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="blocking">Bloquante</Badge>
          <Badge variant="major">Importante</Badge>
          <Badge variant="minor">Mineure</Badge>
          <Badge variant="success">Corrigée</Badge>
          <Badge variant="data">Montant</Badge>
          <Badge variant="outline">Brouillon</Badge>
        </div>
      </Block>

      <Block title="Cartes de chiffres clés">
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            { label: "Chiffre d'affaires", value: formatCurrency(4820000000), delta: "+12,4 %" },
            { label: "Nombre de ventes", value: formatNumber(4913), delta: "+3,1 %" },
            { label: "Score qualité", value: "96 / 100", delta: "+44 pts" },
          ].map((k) => (
            <Card key={k.label}>
              <CardHeader>
                <CardDescription>{k.label}</CardDescription>
                <CardTitle className="tabular text-2xl font-semibold tracking-tight">{k.value}</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="inline-flex items-center gap-0.5 rounded-md bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">
                  <ArrowUpRightIcon className="size-3" /> {k.delta}
                </span>
                <span className="ml-2 text-xs text-muted-foreground">vs période précédente</span>
              </CardContent>
            </Card>
          ))}
        </div>
      </Block>

      <Block title="Onglets de projet et tableau">
        <Tabs defaultValue="donnees">
          <TabsList>
            {["Données", "Audit", "Corrections", "Indicateurs"].map((t) => (
              <TabsTrigger key={t} value={t === "Données" ? "donnees" : t.toLowerCase()}>
                {t}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="donnees" className="mt-4">
            <div className="overflow-hidden rounded-xl border bg-card">
              <Table className="text-[13px]">
                <TableHeader className="bg-surface-2/60">
                  <TableRow>
                    <TableHead><span className="inline-flex items-center gap-1.5"><CalendarIcon className="size-3.5" />Date</span></TableHead>
                    <TableHead><span className="inline-flex items-center gap-1.5"><TypeIcon className="size-3.5" />Client</span></TableHead>
                    <TableHead><span className="inline-flex items-center gap-1.5"><HashIcon className="size-3.5" />Montant</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell>03/09/2026</TableCell>
                    <TableCell>Mamadou Diallo</TableCell>
                    <TableCell className="tabular font-mono">540 000</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell>
                      <span className="underline decoration-severity-major decoration-2 underline-offset-4">45903</span>
                    </TableCell>
                    <TableCell>Fatoumata Camara</TableCell>
                    <TableCell className="tabular font-mono">
                      <span className="underline decoration-severity-blocking decoration-2 underline-offset-4">74 000 GNF</span>
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </TabsContent>
          {["audit", "corrections", "indicateurs"].map((v) => (
            <TabsContent key={v} value={v} className="mt-4 text-sm text-muted-foreground">
              Contenu de l&apos;onglet « {v} ».
            </TabsContent>
          ))}
        </Tabs>
      </Block>

      <Block title="Chargement, progression et état vide">
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardContent className="space-y-3">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-6">
              <ProgressDemo />
              <p className="text-xs text-muted-foreground">
                Les traitements longs affichent leur progression avec des étapes nommées.
              </p>
            </CardContent>
          </Card>
        </div>
        <EmptyState
          icon={InboxIcon}
          title="Aucun jeu de données"
          description="Importez un fichier Excel ou CSV pour démarrer l'audit."
          action={<Button className="h-9 px-3.5">Importer un fichier</Button>}
        />
      </Block>

      <Block title="Fenêtres, panneaux et notifications">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Ouvrir une fenêtre</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Appliquer les corrections sûres ?</DialogTitle>
                <DialogDescription>
                  5 étapes seront appliquées sur 5 612 lignes. Une nouvelle version sera créée ; vous
                  pourrez l&apos;annuler.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
                <DialogClose
                  render={<Button />}
                  onClick={() => toast.success("Corrections appliquées", { description: "Score : 52 → 96" })}
                >
                  Appliquer
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Sheet>
            <SheetTrigger render={<Button variant="outline" />}>Ouvrir un panneau</SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Détail de l&apos;anomalie</SheetTitle>
                <SheetDescription>TYP-03 · Dates dans plusieurs formats</SheetDescription>
              </SheetHeader>
              <div className="space-y-3 px-4 text-sm text-muted-foreground">
                <p>1 248 lignes concernées (25 %). Trois formats détectés : JJ/MM/AAAA, AAAA-MM-JJ et texte.</p>
                <div className="flex items-center gap-2 rounded-lg border bg-surface-2/50 p-3">
                  <DatabaseIcon className="size-4 text-primary" />
                  <span>1 236 dates seront converties, 12 resteront à vérifier.</span>
                </div>
              </div>
            </SheetContent>
          </Sheet>

          <Button variant="outline" onClick={() => toast.success("Projet créé", { description: "« Ventes 2026 » est prêt." })}>
            Notification de succès
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast.error("Import impossible", {
                description: "Le fichier dépasse 50 Mo. Divisez-le ou passez à une formule supérieure.",
              })
            }
          >
            Notification d&apos;erreur
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Palette de commandes : appuyez sur <kbd className="rounded border bg-surface-2 px-1.5 font-mono text-xs">Ctrl K</kbd>.
        </p>
      </Block>
    </div>
  )
}
