"use client"

import { useEffect, useState } from "react"

import { createClient } from "@/lib/supabase/client"

export type JobState = {
  id: string
  type: string
  status: "en_attente" | "en_cours" | "termine" | "echoue"
  progress: number
  step_label: string | null
  error: string | null
  payload: Record<string, unknown>
}

/**
 * Suit des traitements en temps réel (Supabase Realtime, filtré par la RLS),
 * avec une relecture périodique de secours si la connexion temps réel tombe.
 */
export function useJobs(jobIds: string[]) {
  const [jobs, setJobs] = useState<Record<string, JobState>>({})
  const key = jobIds.join(",")

  useEffect(() => {
    if (!key) return
    const supabase = createClient()
    const ids = key.split(",")
    let stopped = false

    const load = async () => {
      const { data } = await supabase
        .from("jobs")
        .select("id, type, status, progress, step_label, error, payload")
        .in("id", ids)
      if (stopped || !data) return
      setJobs((prev) => {
        const next = { ...prev }
        for (const row of data) next[row.id] = row as JobState
        return next
      })
    }

    load()
    const channel = supabase
      .channel(`jobs-${ids[0]}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "jobs", filter: `id=in.(${ids.join(",")})` },
        (msg) => {
          const row = msg.new as JobState
          setJobs((prev) => ({ ...prev, [row.id]: { ...prev[row.id], ...row } }))
        }
      )
      .subscribe()
    const timer = setInterval(load, 4000)

    return () => {
      stopped = true
      clearInterval(timer)
      supabase.removeChannel(channel)
    }
  }, [key])

  const list = jobIds.map((id) => jobs[id]).filter(Boolean) as JobState[]
  const done = list.length === jobIds.length && list.every((j) => j.status === "termine" || j.status === "echoue")
  return { jobs, list, done }
}
