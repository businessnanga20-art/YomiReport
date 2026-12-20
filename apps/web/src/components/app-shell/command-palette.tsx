"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import {
  DatabaseIcon,
  FileTextIcon,
  FolderKanbanIcon,
  LayoutDashboardIcon,
  Loader2Icon,
  type LucideIcon,
  MoonIcon,
  PlusIcon,
  SunIcon,
} from "lucide-react"

import { useTheme } from "@/components/theme/theme-provider"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command"
import { canEdit } from "@/lib/roles"
import { type SearchKind, type SearchResult, searchOrganization } from "@/lib/search"
import { adminNav, appNav, appNavSecondary, filterNav } from "./nav"
import { useShell } from "./shell-context"

const KIND_GROUPS: { kind: SearchKind; heading: string; icon: LucideIcon }[] = [
  { kind: "project", heading: "Projets", icon: FolderKanbanIcon },
  { kind: "dataset", heading: "Jeux de données", icon: DatabaseIcon },
  { kind: "dashboard", heading: "Tableaux de bord", icon: LayoutDashboardIcon },
  { kind: "report", heading: "Rapports", icon: FileTextIcon },
]

/** Recherche dans l'organisation (≥ 2 caractères, temporisée de 250 ms). */
function useOrganizationSearch(query: string) {
  const [state, setState] = useState<{ query: string; results: SearchResult[]; error: boolean }>({
    query: "",
    results: [],
    error: false,
  })
  const q = query.trim()
  const active = q.length >= 2

  useEffect(() => {
    if (!active) return
    let cancelled = false
    const timer = setTimeout(() => {
      searchOrganization(q)
        .then((results) => {
          if (!cancelled) setState({ query: q, results, error: false })
        })
        .catch(() => {
          if (!cancelled) setState({ query: q, results: [], error: true })
        })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [q, active])

  const fresh = active && state.query === q
  return {
    active,
    loading: active && !fresh,
    error: fresh && state.error,
    results: fresh ? state.results : [],
  }
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const { resolvedTheme, setTheme } = useTheme()
  const { role, user } = useShell()
  const nav = [
    ...filterNav(appNav, role),
    ...filterNav(appNavSecondary, role),
    ...(user.isSuperAdmin ? adminNav : []),
  ]

  const [query, setQuery] = useState("")
  const search = useOrganizationSearch(query)

  const changeOpen = (next: boolean) => {
    if (!next) setQuery("")
    onOpenChange(next)
  }

  // Raccourci Ctrl+K / Cmd+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        if (open) setQuery("")
        onOpenChange(!open)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onOpenChange])

  const run = (fn: () => void) => {
    changeOpen(false)
    fn()
  }

  return (
    <CommandDialog open={open} onOpenChange={changeOpen}>
      <Command>
        <CommandInput
          placeholder="Rechercher un projet, un jeu de données, une page…"
          value={query}
          onValueChange={setQuery}
          aria-label="Rechercher dans l'organisation"
        />
        <CommandList>
          <CommandEmpty>
            {search.loading ? (
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <Loader2Icon className="size-4 animate-spin" aria-hidden />
                Recherche en cours…
              </span>
            ) : search.error ? (
              "La recherche a échoué. Vérifiez votre connexion puis réessayez."
            ) : (
              <>
                Aucun résultat pour « {query.trim()} ».
                {query.trim().length < 2 && (
                  <span className="mt-1 block text-xs text-muted-foreground">Saisissez au moins 2 caractères pour chercher dans vos projets.</span>
                )}
              </>
            )}
          </CommandEmpty>
          {search.active && search.loading && (
            <div role="status" className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
              Recherche dans l&apos;organisation…
            </div>
          )}
          {KIND_GROUPS.map(({ kind, heading, icon: Icon }) => {
            const items = search.results.filter((r) => r.kind === kind)
            if (!items.length) return null
            return (
              <CommandGroup key={kind} heading={heading}>
                {items.map((item) => (
                  <CommandItem
                    key={`${kind}-${item.id}`}
                    value={`${kind}-${item.id}`}
                    keywords={[query, item.title]}
                    onSelect={() => run(() => router.push(item.href))}
                  >
                    <Icon />
                    <span className="truncate">{item.title}</span>
                    {item.subtitle && <span className="ml-auto truncate pl-2 text-xs text-muted-foreground">{item.subtitle}</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            )
          })}
          {search.results.length > 0 && <CommandSeparator />}
          <CommandGroup heading="Actions">
            {canEdit(role) && (
              <CommandItem onSelect={() => run(() => router.push("/projets?nouveau=1"))}>
                <PlusIcon />
                Nouveau projet
              </CommandItem>
            )}
            <CommandItem
              onSelect={() => run(() => setTheme(resolvedTheme === "dark" ? "light" : "dark"))}
            >
              {resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
              Passer en mode {resolvedTheme === "dark" ? "clair" : "sombre"}
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Aller à">
            {nav.map((item) => (
              <CommandItem key={item.href} onSelect={() => run(() => router.push(item.href))}>
                <item.icon />
                {item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
      <div className="flex items-center justify-end gap-1 border-t px-3 py-2 text-[11px] text-muted-foreground">
        Ouvrir ou fermer <CommandShortcut className="ml-1">Ctrl K</CommandShortcut>
      </div>
    </CommandDialog>
  )
}
