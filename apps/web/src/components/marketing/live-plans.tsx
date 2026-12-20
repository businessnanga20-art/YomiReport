import { Suspense } from "react"

import { PUBLIC_PLANS, type PublicPlan } from "@/components/marketing/plans-data"
import { getPublicPlans, type Plan } from "@/lib/plans"

/**
 * Rend `render(plans)` avec les formules publiées dans /admin.
 * La coquille statique utilise le repli `PUBLIC_PLANS` ; les valeurs réelles arrivent en streaming.
 */
export function WithPublicPlans({ render }: { render: (plans: PublicPlan[]) => React.ReactNode }) {
  return (
    <Suspense fallback={render(PUBLIC_PLANS)}>
      <LivePlans render={render} />
    </Suspense>
  )
}

async function LivePlans({ render }: { render: (plans: PublicPlan[]) => React.ReactNode }) {
  return render(await loadPublicPlans())
}

async function loadPublicPlans(): Promise<PublicPlan[]> {
  try {
    const plans = await getPublicPlans()
    return plans.length > 0 ? plans.map(toPublicPlan) : PUBLIC_PLANS
  } catch {
    return PUBLIC_PLANS
  }
}

function toPublicPlan(plan: Plan): PublicPlan {
  const fallback = PUBLIC_PLANS.find((p) => p.code === plan.code)
  const l = plan.limits
  const trialDays = l.trial_days
  return {
    code: plan.code,
    name: plan.name,
    tagline: fallback?.tagline ?? "",
    price: plan.prices[1],
    currency: plan.currency,
    featured: fallback?.featured,
    limits: {
      duration: trialDays ? `${trialDays} jours` : (fallback?.limits.duration ?? "Mensuel ou annuel"),
      users: l.users ?? fallback?.limits.users ?? 1,
      filesPerMonth: l.files_per_month ?? fallback?.limits.filesPerMonth ?? 0,
      maxRowsPerFile: l.max_rows_per_file ?? fallback?.limits.maxRowsPerFile ?? 0,
      aiQuestionsPerMonth: l.ai_questions_per_month ?? fallback?.limits.aiQuestionsPerMonth ?? 0,
      storage: l.storage_bytes ? formatStorage(l.storage_bytes) : (fallback?.limits.storage ?? "—"),
      kobo: l.kobo ?? fallback?.limits.kobo ?? false,
      scriptExport: l.script_export ?? fallback?.limits.scriptExport ?? false,
      customLogo: l.custom_logo ?? fallback?.limits.customLogo ?? false,
    },
  }
}

/** 209715200 → « 200 Mo », 5368709120 → « 5 Go » (base 1024, comme les limites en base). */
function formatStorage(bytes: number): string {
  const fmt = (v: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(v)
  const mb = bytes / 1024 ** 2
  return mb >= 1024 ? `${fmt(mb / 1024)} Go` : `${fmt(mb)} Mo`
}
