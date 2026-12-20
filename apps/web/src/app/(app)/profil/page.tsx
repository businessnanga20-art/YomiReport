import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/app-shell/app-shell"
import { PageSkeleton } from "@/components/app-shell/app-shell-skeleton"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { requireOrg } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"
import { ProfileForm } from "./profile-form"

export const metadata: Metadata = { title: "Mon profil" }

async function ProfileContent() {
  const { user } = await requireOrg()
  const supabase = await createClient()
  const { data: profile } = await supabase.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle()

  return (
    <div className="mx-auto max-w-2xl space-y-8 px-4 py-8 sm:px-8">
      <PageHeader title="Mon profil" description={user.email} />
      <ProfileForm defaults={{ fullName: profile?.full_name ?? "", phone: profile?.phone ?? "" }} />
      <Card>
        <CardHeader>
          <CardTitle>Mot de passe</CardTitle>
          <CardDescription>Choisissez un nouveau mot de passe pour votre compte.</CardDescription>
        </CardHeader>
        <CardContent className="mt-4">
          <Link href="/nouveau-mot-de-passe" className={cn(buttonVariants({ variant: "outline" }), "h-9")}>
            Changer le mot de passe
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton rows={1} />}>
      <ProfileContent />
    </Suspense>
  )
}
