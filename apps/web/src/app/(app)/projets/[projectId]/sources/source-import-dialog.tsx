"use client"

import Link from "next/link"
import { useMemo, useState, useTransition } from "react"
import { Loader2Icon, PlugIcon } from "lucide-react"
import { toast } from "sonner"

import { Field, FormAlert } from "@/components/forms/field"
import { SubmitButton } from "@/components/forms/submit-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import type { ConnectionOption, SourceTable } from "@/lib/connections"
import { type PublicCatalog, importSourceAction, listTablesAction, publicCatalogAction } from "./source-actions"

const PUBLIC = "public"

/** Import d'une table d'une connexion, ou d'indicateurs publics de la Banque mondiale. */
export function SourceImportDialog({ projectId, connections, disabled }: { projectId: string; connections: ConnectionOption[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" className="h-9" disabled={disabled} onClick={() => setOpen(true)}>
        <PlugIcon data-icon="inline-start" />
        Connecter une source
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle>Connecter une source</DialogTitle>
            <DialogDescription>YomiReport relit la source et réapplique vos corrections quand elle change.</DialogDescription>
          </DialogHeader>
          <SourceForm projectId={projectId} connections={connections} close={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function SourceForm({ projectId, connections, close }: { projectId: string; connections: ConnectionOption[]; close: () => void }) {
  const [from, setFrom] = useState("")
  const [tables, setTables] = useState<SourceTable[] | null>(null)
  const [catalog, setCatalog] = useState<PublicCatalog | null>(null)
  const [table, setTable] = useState("")
  const [indicators, setIndicators] = useState<string[]>([])
  const [countries, setCountries] = useState<string[]>([])
  const [years, setYears] = useState({ start: 2000, end: new Date().getFullYear() })
  const [name, setName] = useState("")
  const [auto, setAuto] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loading, load] = useTransition()
  const [pending, start] = useTransition()
  const ready = from === PUBLIC ? Boolean(catalog) : Boolean(tables)

  function choose(value: string) {
    setFrom(value)
    setTables(null)
    setTable("")
    setError(null)
    setName(value === PUBLIC ? "Indicateurs de la Banque mondiale" : "")
    if (!value) return
    load(async () => {
      if (value === PUBLIC) {
        const res = await publicCatalogAction(projectId)
        if (res.ok) setCatalog(res.data!)
        else setError(res.error)
      } else {
        const res = await listTablesAction(projectId, value)
        if (res.ok) setTables(res.data!)
        else setError(res.error)
      }
    })
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const picked = tables?.[Number(table)]
    if (from !== PUBLIC && (table === "" || !picked)) return setError("Choisissez un élément à importer.")
    start(async () => {
      const source = picked ? { connection_id: from, schema: picked.schema, table: picked.table } : { indicators, countries, ...years }
      const res = await importSourceAction(projectId, { name, auto, source })
      if (!res.ok) return setError(res.error)
      toast.success(res.message)
      close()
    })
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormAlert message={error} />
      <Field
        id="src-from"
        label="Source"
        hint={
          <>
            Pour relier un service (base de données, Google, Microsoft, Salesforce…), ouvrez <Link href="/sources" className="underline underline-offset-4">Sources</Link>.
          </>
        }
      >
        <NativeSelect id="src-from" className="[&_select]:h-9" value={from} onChange={(e) => choose(e.target.value)}>
          <option value="">Choisir…</option>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={PUBLIC}>Données publiques de la Banque mondiale</option>
        </NativeSelect>
      </Field>
      {loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <Loader2Icon className="size-4 animate-spin" />
          Lecture de la source…
        </p>
      )}
      {from !== PUBLIC && tables && (
        <Field id="src-table" label="Table, rapport ou fichier">
          <NativeSelect
            id="src-table"
            className="[&_select]:h-9"
            value={table}
            onChange={(e) => {
              setTable(e.target.value)
              setName(tables[Number(e.target.value)]?.label.slice(0, 200) ?? "")
            }}
          >
            <option value="">{tables.length ? "Choisir…" : "Rien de lisible avec ce compte"}</option>
            {tables.map((t, i) => (
              <option key={`${t.schema}.${t.table}`} value={i}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      {from === PUBLIC && catalog && (
        <>
          <PickList
            id="src-ind"
            label={`Indicateurs (${indicators.length} sur 10)`}
            options={catalog.indicators.map((i) => ({ value: i.code, label: `${i.theme} — ${i.label}` }))}
            value={indicators}
            onChange={setIndicators}
          />
          <PickList id="src-country" label={`Pays (${countries.length})`} options={catalog.countries.map((c) => ({ value: c.code, label: c.name }))} value={countries} onChange={setCountries} />
          <div className="grid grid-cols-2 gap-4">
            {(["start", "end"] as const).map((k) => (
              <Field key={k} id={`src-${k}`} label={k === "start" ? "De l'année" : "À l'année"}>
                <Input id={`src-${k}`} type="number" className="h-9" min={1960} max={2100} value={years[k]} onChange={(e) => setYears({ ...years, [k]: Number(e.target.value) })} />
              </Field>
            ))}
          </div>
        </>
      )}
      {ready && (
        <>
          <Field id="src-name" label="Nom du jeu de données">
            <Input id="src-name" className="h-9" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Actualiser automatiquement une fois par jour
          </label>
        </>
      )}
      <DialogFooter>
        <SubmitButton pending={pending} pendingLabel="Lancement…" disabled={!ready}>
          Importer
        </SubmitButton>
      </DialogFooter>
    </form>
  )
}

function PickList({ id, label, options, value, onChange }: { id: string; label: string; options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  const [search, setSearch] = useState("")
  const shown = useMemo(() => {
    const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    return options.filter((o) => plain(o.label).includes(plain(search)))
  }, [options, search])
  return (
    <Field id={id} label={label}>
      <Input id={id} className="h-9" placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="max-h-40 overflow-y-auto rounded-lg border p-1">
        {shown.map((o) => (
          <li key={o.value}>
            <label className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={value.includes(o.value)}
                onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))}
              />
              {o.label}
            </label>
          </li>
        ))}
      </ul>
    </Field>
  )
}
