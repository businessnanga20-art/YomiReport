"use client"

import { useSearchParams } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import { CheckIcon, MessageCircleIcon, RotateCcwIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { formatRelative } from "@/lib/format"
import type { Person } from "@/lib/project-people"
import { cn } from "@/lib/utils"
import { type CommentTarget, type CommentView, type CommentsData, changeCommentAction, loadCommentsAction, postCommentAction } from "./actions"

/** Discussion attachée à un projet, un tableau de bord, un rapport ou un récit. */
export function CommentsButton({ projectId, target, label = "Commentaires", compact }: { projectId: string; target: CommentTarget; label?: string; compact?: boolean }) {
  const linked = useSearchParams().get("commentaires") === target.id
  const [open, setOpen] = useState(linked)
  return (
    <>
      <Button variant="outline" size={compact ? "icon-sm" : undefined} className={compact ? undefined : "h-9"} onClick={() => setOpen(true)} aria-label={compact ? label : undefined}>
        <MessageCircleIcon data-icon={compact ? undefined : "inline-start"} />
        {!compact && label}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full gap-0 sm:max-w-md">
          <SheetTitle className="border-b p-4 text-base font-semibold">{label}</SheetTitle>
          {open && <Discussion projectId={projectId} target={target} />}
        </SheetContent>
      </Sheet>
    </>
  )
}

function Discussion({ projectId, target }: { projectId: string; target: CommentTarget }) {
  const [data, setData] = useState<CommentsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showResolved, setShowResolved] = useState(false)
  const [version, setVersion] = useState(0)
  const [pending, start] = useTransition()
  const { type, id } = target
  const reload = () => setVersion((v) => v + 1)

  useEffect(() => {
    let live = true
    void loadCommentsAction(projectId, { type, id }).then((res) => {
      if (!live) return
      if (res.ok) setData(res.data!)
      else setError(res.error)
    })
    return () => {
      live = false
    }
  }, [projectId, type, id, version])

  if (error) return <p className="p-4 text-sm text-destructive">{error}</p>
  if (!data)
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    )

  const act = (commentId: string, change: "resolve" | "reopen" | "delete") =>
    start(async () => {
      const res = await changeCommentAction(projectId, commentId, change)
      if (res.ok) reload()
      else toast.error(res.error)
    })
  const threads = data.comments.filter((c) => !c.parentId)
  const resolved = threads.filter((c) => c.resolved).length
  const row = (c: CommentView, root: boolean) => (
    <div key={c.id} className={cn("space-y-1", !root && "ml-4 border-l pl-3")}>
      <div className="flex items-center gap-2">
        <span className="font-medium">{c.author}</span>
        <span className="text-xs text-muted-foreground">{formatRelative(c.createdAt)}</span>
        <span className="ml-auto flex">
          {root && (data.canModerate || c.mine) && (
            <Button variant="ghost" size="icon-xs" disabled={pending} onClick={() => act(c.id, c.resolved ? "reopen" : "resolve")} aria-label={c.resolved ? "Rouvrir la discussion" : "Marquer comme réglé"}>
              {c.resolved ? <RotateCcwIcon /> : <CheckIcon />}
            </Button>
          )}
          {(c.mine || data.isAdmin) && (
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={pending}
              onClick={() => window.confirm(root ? "Supprimer ce commentaire et ses réponses ?" : "Supprimer cette réponse ?") && act(c.id, "delete")}
              aria-label="Supprimer le commentaire"
            >
              <Trash2Icon />
            </Button>
          )}
        </span>
      </div>
      <p className="break-words whitespace-pre-wrap">{c.body}</p>
    </div>
  )

  return (
    <>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {resolved > 0 && (
          <Button variant="link" className="h-auto p-0" onClick={() => setShowResolved(!showResolved)}>
            {showResolved ? "Masquer les discussions réglées" : `Afficher les discussions réglées (${resolved})`}
          </Button>
        )}
        {threads.length === 0 && <p className="py-8 text-center text-muted-foreground">Aucun commentaire. Lancez la discussion : écrivez @ pour prévenir quelqu&apos;un.</p>}
        {threads
          .filter((t) => showResolved || !t.resolved)
          .map((t) => (
            <div key={t.id} className={cn("space-y-3 rounded-lg border p-3", t.resolved && "opacity-70")}>
              {row(t, true)}
              {data.comments.filter((c) => c.parentId === t.id).map((c) => row(c, false))}
              {!t.resolved && <Composer projectId={projectId} target={target} parentId={t.id} people={data.people} onPosted={reload} />}
            </div>
          ))}
      </div>
      <div className="border-t p-4">
        <Composer projectId={projectId} target={target} parentId={null} people={data.people} onPosted={reload} />
      </div>
    </>
  )
}

function Composer({ projectId, target, parentId, people, onPosted }: { projectId: string; target: CommentTarget; parentId: string | null; people: Person[]; onPosted: () => void }) {
  const [body, setBody] = useState("")
  const [picked, setPicked] = useState<Person[]>([])
  const [pending, start] = useTransition()
  const ref = useRef<HTMLTextAreaElement>(null)
  // « @jea » en fin de texte : propose les membres dont le nom correspond.
  const typed = /(?:^|\s)@([\p{L}\p{N}.'-]*)$/u.exec(body)?.[1]
  const matches = typed === undefined ? [] : people.filter((p) => p.name.toLowerCase().includes(typed.toLowerCase())).slice(0, 6)

  function send(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const mentions = picked.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id)
      const res = await postCommentAction(projectId, { target, parentId, body, mentions })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setBody("")
      setPicked([])
      onPosted()
    })
  }

  return (
    <form onSubmit={send} className="space-y-2">
      <Textarea ref={ref} rows={parentId ? 1 : 3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={parentId ? "Répondre…" : "Écrire un commentaire…"} aria-label={parentId ? "Répondre" : "Écrire un commentaire"} />
      {matches.length > 0 && (
        <ul className="rounded-lg border bg-popover p-1" aria-label="Membres à mentionner">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full rounded px-2 py-1 text-left hover:bg-muted"
                onClick={() => {
                  setBody(body.replace(/@[^\s@]*$/u, `@${p.name} `))
                  setPicked([...picked, p])
                  ref.current?.focus()
                }}
              >
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {(body.trim() || !parentId) && (
        <Button type="submit" size="sm" disabled={pending || !body.trim()}>
          {parentId ? "Répondre" : "Publier"}
        </Button>
      )}
    </form>
  )
}
