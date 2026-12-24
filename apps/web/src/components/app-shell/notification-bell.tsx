"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import { BellIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { formatRelative } from "@/lib/format"
import { usePolling } from "@/lib/use-polling"
import { cn } from "@/lib/utils"

type Item = { id: string; title: string; body: string | null; href: string | null; read_at: string | null; created_at: string }

export function NotificationBell() {
  const [items, setItems] = useState<Item[]>([])
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const tick = usePolling(60_000)

  useEffect(() => {
    const ctl = new AbortController()
    fetch("/api/notifications", { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return
        setItems(d.items)
        setUnread(d.unread)
      })
      .catch(() => {})
    return () => ctl.abort()
  }, [tick, pathname])

  function toggle(next: boolean) {
    setOpen(next)
    if (next || !unread) return
    // Lues à la fermeture : elles restent mises en évidence pendant la lecture.
    setUnread(0)
    setItems((list) => list.map((i) => ({ ...i, read_at: i.read_at ?? new Date().toISOString() })))
    void fetch("/api/notifications", { method: "POST" }).catch(() => {})
  }

  return (
    <>
      <Button variant="ghost" size="icon" className="relative" onClick={() => toggle(true)} aria-label={unread ? `Notifications (${unread} non lues)` : "Notifications"}>
        <BellIcon className="size-[17px]" />
        {unread > 0 && <span className="absolute top-0.5 right-0.5 min-w-4 rounded-full bg-severity-blocking px-1 text-[10px] leading-4 font-semibold text-white tabular-nums">{unread > 99 ? "99+" : unread}</span>}
      </Button>
      <Sheet open={open} onOpenChange={toggle}>
        <SheetContent className="w-full gap-0 sm:max-w-md">
          <SheetTitle className="border-b p-4 text-base font-semibold">Notifications</SheetTitle>
          <div className="flex-1 overflow-y-auto">
            {items.length === 0 && <p className="px-6 py-12 text-center text-muted-foreground">Rien pour l&apos;instant. Vous serez prévenu ici des mentions, des réponses, des alertes et des tâches terminées.</p>}
            <ul className="divide-y">
              {items.map((n) => (
                <li key={n.id}>
                  <Link href={n.href ?? "/projets"} onClick={() => toggle(false)} className={cn("block space-y-1 p-4 transition-colors hover:bg-muted/50", !n.read_at && "bg-primary/5")}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">{n.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(n.created_at)}</span>
                    </span>
                    {n.body && <span className="line-clamp-3 whitespace-pre-line text-muted-foreground">{n.body}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
