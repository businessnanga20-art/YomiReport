"use client"

import { useMemo, useState } from "react"
import { CopyMinusIcon, EyeIcon, Loader2Icon, PencilLineIcon, PlayIcon, SquareDashedIcon, Trash2Icon, WandSparklesIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatNumber } from "@/lib/format"
import type { Step } from "@/lib/quality"
import { cn } from "@/lib/utils"
import { PreviewDialog, useApply } from "./correction-plan"

export type CleanColumn = {
  name: string
  type: string | null
  role: string | null
  sensitive: boolean
  missing: number
  distinct: number
  numeric: boolean
}

type Props = { datasetId: string; versionId: string; rowCount: number; exactDuplicates: number | null; columns: CleanColumn[] }

/** Nettoyage courant, sans passer par le plan : valeurs manquantes, doublons, noms des colonnes. */
export function QuickClean(props: Props) {
  const withGaps = props.columns.filter((c) => c.missing > 0)
  return (
    <section className="rounded-xl border bg-card p-5 shadow-soft">
      <h2 className="text-base font-semibold tracking-tight">Nettoyage rapide</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Les trois gestes les plus demandés. Rien n&apos;est écrasé : chaque application crée une nouvelle version, que vous pouvez annuler.
      </p>
      <Tabs defaultValue="missing" className="mt-4">
        <TabsList className="h-10 w-full sm:w-fit">
          <TabsTrigger value="missing" className="px-3">
            <SquareDashedIcon />
            Valeurs manquantes
            {withGaps.length > 0 && <Badge variant="outline">{withGaps.length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="duplicates" className="px-3">
            <CopyMinusIcon />
            Doublons
            {props.exactDuplicates ? <Badge variant="outline">{formatNumber(props.exactDuplicates)}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="columns" className="px-3">
            <PencilLineIcon />
            Colonnes
          </TabsTrigger>
        </TabsList>
        <TabsContent value="missing" className="pt-4">
          <MissingTab {...props} gaps={withGaps} />
        </TabsContent>
        <TabsContent value="duplicates" className="pt-4">
          <DuplicatesTab {...props} />
        </TabsContent>
        <TabsContent value="columns" className="pt-4">
          <ColumnsTab {...props} />
        </TabsContent>
      </Tabs>
    </section>
  )
}

function ApplyBar({ children, disabled, pending, onApply, label }: { children?: React.ReactNode; disabled: boolean; pending: boolean; onApply: () => void; label: string }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
      <div className="min-w-0 flex-1 text-sm text-muted-foreground">{children}</div>
      <Button className="h-9" disabled={disabled || pending} onClick={onApply}>
        {pending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
        {label}
      </Button>
    </div>
  )
}

// --------------------------------------------------------------------------- Valeurs manquantes

type Choice = { action: string; value?: string; group?: string }

const isDate = (c: CleanColumn) => /date/i.test(c.type ?? "")
const isIdentifier = (c: CleanColumn) => /^(identifiant|id|code)/i.test(c.role ?? "")

function actionsFor(c: CleanColumn): { value: string; label: string }[] {
  const keep = { value: "", label: "Laisser vide" }
  const near = [
    { value: "ffill", label: "Reprendre la valeur de la ligne précédente" },
    { value: "bfill", label: "Reprendre la valeur de la ligne suivante" },
  ]
  const drop = { value: "drop", label: "Supprimer ces lignes" }
  const constant = { value: "constant", label: isDate(c) ? "Mettre une date précise" : "Mettre une valeur précise" }
  if (c.numeric)
    return [
      keep,
      { value: "median", label: "Remplacer par la médiane" },
      { value: "mean", label: "Remplacer par la moyenne" },
      { value: "zero", label: "Remplacer par zéro" },
      { value: "group_median", label: "Médiane par groupe" },
      { value: "group_mean", label: "Moyenne par groupe" },
      { value: "interpolate", label: "Valeur intermédiaire entre les voisines" },
      { value: "mode", label: "Valeur la plus fréquente" },
      constant,
      ...near,
      drop,
    ]
  if (isDate(c)) return [keep, ...near, constant, drop]
  return [keep, { value: "unknown", label: "Écrire « Non renseigné »" }, { value: "mode", label: "Valeur la plus fréquente" }, constant, ...near, drop]
}

/** Choix prudent : on n'invente ni date, ni identifiant, ni donnée personnelle ; ni rien quand la colonne est surtout vide. */
function recommended(c: CleanColumn, rows: number): string {
  if (c.sensitive || isDate(c) || isIdentifier(c) || c.missing / Math.max(1, rows) > 0.4) return ""
  return c.numeric ? "median" : "unknown"
}

function stepOf(c: CleanColumn, choice: Choice): Step | null {
  const impute = (method: string, extra: Record<string, unknown> = {}): Step => ({ op: "impute", params: { column: c.name, method, ...extra } })
  switch (choice.action) {
    case "":
      return null
    case "drop":
      return { op: "drop_missing_rows", params: { columns: [c.name] } }
    case "zero":
      return impute("constant", { value: 0 })
    case "unknown":
      return impute("constant", { value: "Non renseigné" })
    case "constant":
      return choice.value?.trim() ? impute("constant", { value: choice.value.trim() }) : null
    case "group_mean":
    case "group_median":
      return choice.group ? impute(choice.action, { group_column: choice.group }) : null
    default:
      return impute(choice.action)
  }
}

function MissingTab({ datasetId, versionId, rowCount, columns, gaps }: Props & { gaps: CleanColumn[] }) {
  const { apply, pending, busy } = useApply({ datasetId, versionId })
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [preview, setPreview] = useState<{ step: Step; title: string } | null>(null)
  const groups = columns.filter((c) => !c.numeric && !c.sensitive && c.distinct >= 2 && c.distinct <= 50)
  const steps = useMemo(() => {
    const list = gaps.map((c) => stepOf(c, choices[c.name] ?? { action: "" })).filter((s): s is Step => s !== null)
    // Les suppressions d'abord : les moyennes portent ensuite sur les lignes gardées.
    return [...list.filter((s) => s.op === "drop_missing_rows"), ...list.filter((s) => s.op !== "drop_missing_rows")]
  }, [gaps, choices])
  const set = (name: string, patch: Partial<Choice>) => setChoices((all) => ({ ...all, [name]: { ...(all[name] ?? { action: "" }), ...patch } }))
  const estimated = steps.some((s) => s.op === "impute")

  return (
    <div>
      {gaps.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune cellule vide dans ce jeu de données.</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {gaps.length} colonne{gaps.length > 1 ? "s ont" : " a"} des cellules vides. Choisissez que faire pour chacune.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setChoices(Object.fromEntries(gaps.map((c) => [c.name, { action: recommended(c, rowCount) }])))}
            >
              <WandSparklesIcon data-icon="inline-start" />
              Proposer un choix prudent
            </Button>
          </div>
          <ul className="max-h-[28rem] divide-y overflow-y-auto rounded-lg border">
            {gaps.map((c) => {
              const choice = choices[c.name] ?? { action: "" }
              const step = stepOf(c, choice)
              const rate = c.missing / Math.max(1, rowCount)
              return (
                <li key={c.name} className="grid items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{c.name}</p>
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className={cn("block h-full rounded-full", rate > 0.4 ? "bg-severity-blocking" : rate > 0.1 ? "bg-severity-major" : "bg-primary")} style={{ width: `${Math.max(4, Math.min(100, rate * 100))}%` }} />
                      </span>
                      {formatNumber(c.missing)} vide{c.missing > 1 ? "s" : ""} ({formatNumber(Math.round(rate * 1000) / 10)} %)
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <NativeSelect className="min-w-56 flex-1" aria-label={`Traitement de ${c.name}`} value={choice.action} onChange={(e) => set(c.name, { action: e.target.value })}>
                      {actionsFor(c).map((a) => (
                        <option key={a.value} value={a.value}>
                          {a.label}
                        </option>
                      ))}
                    </NativeSelect>
                    {choice.action === "constant" && (
                      <Input
                        className="w-40"
                        aria-label={`Valeur pour ${c.name}`}
                        placeholder={isDate(c) ? "JJ/MM/AAAA" : "Valeur"}
                        value={choice.value ?? ""}
                        onChange={(e) => set(c.name, { value: e.target.value })}
                      />
                    )}
                    {choice.action.startsWith("group_") && (
                      <NativeSelect className="w-44" aria-label={`Groupe pour ${c.name}`} value={choice.group ?? ""} onChange={(e) => set(c.name, { group: e.target.value })}>
                        <option value="">Groupé par…</option>
                        {groups.map((g) => (
                          <option key={g.name} value={g.name}>
                            {g.name}
                          </option>
                        ))}
                      </NativeSelect>
                    )}
                  </div>
                  <Button variant="ghost" size="sm" disabled={!step} onClick={() => step && setPreview({ step, title: c.name })}>
                    <EyeIcon data-icon="inline-start" />
                    Aperçu
                  </Button>
                </li>
              )
            })}
          </ul>
          <ApplyBar disabled={!steps.length || busy} pending={pending} onApply={() => apply(steps, [], "Traitement des valeurs manquantes")} label={steps.length > 1 ? `Appliquer aux ${steps.length} colonnes` : "Appliquer"}>
            {estimated && "Une valeur complétée est une estimation, pas une mesure : le rapport le signalera à vos lecteurs."}
          </ApplyBar>
        </>
      )}
      <FakeMissing datasetId={datasetId} versionId={versionId} columns={columns} onPreview={(step, title) => setPreview({ step, title })} />
      {preview && (
        <PreviewDialog
          open
          onOpenChange={(o) => !o && setPreview(null)}
          ctx={{ datasetId }}
          step={preview.step}
          title={preview.title}
          applying={pending}
          disabled={busy}
          onApply={() => apply([preview.step], [], undefined, () => setPreview(null))}
        />
      )}
    </div>
  )
}

/** L'inverse : une valeur saisie (0, 9999, « - ») qui voulait dire « rien ». */
function FakeMissing({ datasetId, versionId, columns, onPreview }: { datasetId: string; versionId: string; columns: CleanColumn[]; onPreview: (s: Step, title: string) => void }) {
  const { apply, pending, busy } = useApply({ datasetId, versionId })
  const [column, setColumn] = useState("")
  const [text, setText] = useState("")
  const values = text.split(";").map((v) => v.trim()).filter(Boolean)
  const step: Step | null = column && values.length ? { op: "replace_sentinel", params: { column, values } } : null
  return (
    <div className="mt-5 rounded-lg bg-muted/40 p-4">
      <p className="text-sm font-medium">Vider une valeur qui n&apos;en est pas une</p>
      <p className="text-xs text-muted-foreground">Par exemple 0, 9999, « - » ou « inconnu » saisis à la place d&apos;un vide : ils faussent les moyennes. Séparez plusieurs valeurs par un point-virgule.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <NativeSelect className="w-56" aria-label="Colonne concernée" value={column} onChange={(e) => setColumn(e.target.value)}>
          <option value="">Colonne…</option>
          {columns.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <Input className="w-52" aria-label="Valeurs à vider" placeholder="0 ; 9999 ; -" value={text} onChange={(e) => setText(e.target.value)} />
        <Button variant="ghost" size="sm" disabled={!step} onClick={() => step && onPreview(step, column)}>
          <EyeIcon data-icon="inline-start" />
          Aperçu
        </Button>
        <Button variant="outline" size="sm" disabled={!step || pending || busy} onClick={() => step && apply([step], [])}>
          Vider ces valeurs
        </Button>
      </div>
    </div>
  )
}

// --------------------------------------------------------------------------- Doublons

function DuplicatesTab({ datasetId, versionId, exactDuplicates, columns }: Props) {
  const { apply, pending, busy } = useApply({ datasetId, versionId })
  const [mode, setMode] = useState<"exact" | "columns">("exact")
  const [keys, setKeys] = useState<string[]>([])
  const [strategy, setStrategy] = useState("first")
  const [dateColumn, setDateColumn] = useState("")
  const [open, setOpen] = useState(false)
  const dates = columns.filter(isDate)

  let step: Step | null = null
  if (mode === "exact") step = { op: "drop_exact_duplicates", params: {} }
  else if (keys.length > 1 || (keys.length === 1 && strategy === "first")) step = { op: "drop_exact_duplicates", params: { columns: keys } }
  else if (keys.length === 1 && (strategy !== "most_recent" || dateColumn))
    step = { op: "resolve_id_duplicates", params: { id_column: keys[0], strategy, ...(strategy === "most_recent" ? { date_column: dateColumn } : {}) } }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Type de doublons">
        {(
          [
            ["exact", "Lignes entièrement identiques", exactDuplicates ? `${formatNumber(exactDuplicates)} ligne(s) concernée(s) d'après l'audit.` : "Toutes les cellules sont les mêmes : une erreur de copie, le plus souvent."],
            ["columns", "Même valeur dans certaines colonnes", "Par exemple deux lignes avec le même numéro de facture ou le même client et la même date."],
          ] as const
        ).map(([value, title, hint]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className={cn("rounded-lg border p-4 text-left transition-colors hover:border-primary/40", mode === value && "border-primary bg-primary/5")}
          >
            <span className="block text-sm font-medium">{title}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
          </button>
        ))}
      </div>
      {mode === "columns" && (
        <div className="space-y-3">
          <div>
            <p className="mb-2 text-sm font-medium">Deux lignes sont des doublons si elles ont le même…</p>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {columns.map((c) => {
                const on = keys.includes(c.name)
                return (
                  <button
                    key={c.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setKeys(on ? keys.filter((k) => k !== c.name) : [...keys, c.name])}
                    className={cn("rounded-md border px-2.5 py-1 text-sm transition-colors hover:bg-muted", on && "border-primary bg-primary/10 text-primary")}
                  >
                    {c.name}
                  </button>
                )
              })}
            </div>
          </div>
          {keys.length === 1 && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="keep">Ligne à garder</Label>
                <NativeSelect id="keep" className="w-56" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                  <option value="first">La première</option>
                  <option value="most_complete">La plus complète</option>
                  {dates.length > 0 && <option value="most_recent">La plus récente</option>}
                </NativeSelect>
              </div>
              {strategy === "most_recent" && (
                <div className="space-y-1.5">
                  <Label htmlFor="keep-date">D&apos;après la date</Label>
                  <NativeSelect id="keep-date" className="w-56" value={dateColumn} onChange={(e) => setDateColumn(e.target.value)}>
                    <option value="">Colonne…</option>
                    {dates.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <ApplyBar disabled={!step || busy} pending={pending} onApply={() => setOpen(true)} label="Voir les lignes à supprimer">
        Vous verrez les lignes concernées avant de confirmer.
      </ApplyBar>
      {step && open && (
        <PreviewDialog
          open
          onOpenChange={setOpen}
          ctx={{ datasetId }}
          step={step}
          title="Doublons"
          applying={pending}
          disabled={busy}
          onApply={() => step && apply([step], [], "Suppression des doublons", () => setOpen(false))}
        />
      )}
    </div>
  )
}

// --------------------------------------------------------------------------- Colonnes

/** « DATE_VENTE » ou « prixUnitaire » → « Date vente », « Prix unitaire ». */
function tidyName(name: string): string {
  const words = name
    .replace(/([a-zà-ÿ])([A-ZÀ-Þ])/g, "$1 $2")
    .replace(/[_\s]+/g, " ")
    .replace(/\s*\.\s*/g, ". ")
    .trim()
  if (!words) return name
  const lowered = words === words.toUpperCase() && words.length > 4 ? words.toLowerCase() : words.replace(/\b[A-ZÀ-Þ][a-zà-ÿ]+/g, (w, i) => (i === 0 ? w : w.toLowerCase()))
  return lowered.charAt(0).toUpperCase() + lowered.slice(1)
}

function ColumnsTab({ datasetId, versionId, columns }: Props) {
  const { apply, pending, busy } = useApply({ datasetId, versionId })
  const [names, setNames] = useState<Record<string, string>>({})
  const [removed, setRemoved] = useState<string[]>([])
  const mapping = Object.fromEntries(
    columns
      .filter((c) => !removed.includes(c.name))
      .map((c) => [c.name, (names[c.name] ?? c.name).trim()] as const)
      .filter(([from, to]) => to && to !== from)
  )
  const finals = columns.filter((c) => !removed.includes(c.name)).map((c) => (mapping[c.name] ?? c.name).toLowerCase())
  const clash = finals.find((n, i) => finals.indexOf(n) !== i)
  const changes = Object.keys(mapping).length
  const steps: Step[] = [
    ...(removed.length ? [{ op: "drop_columns", params: { columns: removed } }] : []),
    ...(changes ? [{ op: "rename_columns", params: { mapping } }] : []),
  ]

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Ces noms apparaissent dans les graphiques et les rapports : choisissez ceux que vos lecteurs comprendront.</p>
        <Button variant="outline" size="sm" onClick={() => setNames(Object.fromEntries(columns.map((c) => [c.name, tidyName(c.name)])))}>
          <WandSparklesIcon data-icon="inline-start" />
          Proposer des noms lisibles
        </Button>
      </div>
      <ul className="grid max-h-[28rem] gap-2 overflow-y-auto pr-1 lg:grid-cols-2">
        {columns.map((c) => {
          const gone = removed.includes(c.name)
          return (
            <li key={c.name} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2", mapping[c.name] && "border-primary/50 bg-primary/5", gone && "border-destructive/40 bg-destructive/5")}>
              <span className={cn("w-2/5 truncate text-sm text-muted-foreground", gone && "line-through")} title={c.name}>
                {c.name}
              </span>
              <Input aria-label={`Nouveau nom de ${c.name}`} maxLength={120} disabled={gone} value={names[c.name] ?? c.name} onChange={(e) => setNames((n) => ({ ...n, [c.name]: e.target.value }))} />
              <Button
                variant="ghost"
                size="icon"
                aria-label={gone ? `Garder ${c.name}` : `Supprimer la colonne ${c.name}`}
                title={gone ? "Garder la colonne" : "Supprimer la colonne"}
                aria-pressed={gone}
                onClick={() => setRemoved(gone ? removed.filter((r) => r !== c.name) : [...removed, c.name])}
              >
                <Trash2Icon className={gone ? "text-destructive" : undefined} />
              </Button>
            </li>
          )
        })}
      </ul>
      <ApplyBar
        disabled={!steps.length || Boolean(clash) || removed.length >= columns.length || busy}
        pending={pending}
        onApply={() => apply(steps, [], "Mise à jour des colonnes")}
        label="Appliquer"
      >
        {clash ? (
          <span role="alert" className="text-destructive">Deux colonnes porteraient le même nom : « {clash} ».</span>
        ) : (
          steps.length > 0 && (
            <>
              {changes > 0 && `${changes} colonne${changes > 1 ? "s" : ""} renommée${changes > 1 ? "s" : ""}. `}
              {removed.length > 0 && `${removed.length} supprimée${removed.length > 1 ? "s" : ""}. `}
              Les indicateurs déjà créés sur les anciens noms seront à refaire.
            </>
          )
        )}
      </ApplyBar>
    </div>
  )
}
