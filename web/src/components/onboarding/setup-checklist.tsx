import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, X } from 'lucide-react'
import { onboardingApi, onboardingStatusQuery } from '@/api/endpoints/onboarding'
import { campaignsApi } from '@/api/endpoints/campaigns'
import { inboxApi } from '@/api/endpoints/inbox'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'
import { cn } from '@/lib/utils'
import { firstCampaign } from '@/lib/first-campaign'

export function SetupChecklist() {
  const canSetUp = useAuthStore(
    (state) =>
      state.user?.role === 'admin' &&
      state.hasCapability('page.settings') &&
      state.hasCapability('page.campaigns') &&
      state.hasCapability('page.import'),
  )
  const scope = useAuthStore((state) => state.dashboardScope)
  const queryClient = useQueryClient()
  const { data: status } = useQuery({
    ...onboardingStatusQuery,
    enabled: canSetUp,
    refetchOnMount: 'always',
  })
  const progress = useQuery({
    queryKey: ['first-campaign', scope],
    enabled: canSetUp && !!status && !status.dismissed,
    refetchOnMount: 'always',
    retry: false,
    meta: { silent: true },
    queryFn: async () => {
      const result = await campaignsApi.list({ limit: 1 })
      if (
        !result ||
        !Array.isArray(result.campaigns) ||
        typeof result.total !== 'number' ||
        (result.total > 0 && !result.campaigns[0]?.id)
      )
        throw new Error('Campaign status unavailable')
      const latest = result.campaigns[0]
      if (
        latest &&
        (latest.status !== 'draft' ||
          result.total > (result.summary?.byStatus.draft ?? result.total))
      )
        return null
      const health = await inboxApi.channelHealth()
      if (!health?.whatsapp || !health.email) throw new Error('Channel status unavailable')
      return {
        latest,
        emailVerified: health.email.verified ?? 0,
        whatsappConfigured: health.whatsapp.campaignReady ?? 0,
      }
    },
  })
  const dismiss = useMutation({
    mutationFn: () => onboardingApi.dismiss(true),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: onboardingStatusQuery.queryKey }),
  })

  if (!canSetUp || !status || status.dismissed || progress.isPending) return null
  if (progress.isError)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-4 text-sm">
        <span>Could not check first campaign progress.</span>
        <Button size="sm" variant="secondary" onClick={() => void progress.refetch()}>
          Check again
        </Button>
      </div>
    )
  if (!progress.data) return null
  const plan = firstCampaign({
    profile: status.steps.profile,
    leads: status.counts.leads,
    ...progress.data,
  })
  if (!plan) return null
  const next = plan.steps[plan.next]
  return (
    <section
      className="rounded-lg border border-border bg-surface p-4 sm:p-5"
      aria-label="First campaign"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Prepare your first campaign</h2>
          <p className="mt-1 text-xs text-text-secondary">
            {plan.count === 4
              ? 'Draft saved. Review it before launch.'
              : plan.count + ' of 4 preparation steps complete'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Hide this checklist"
          onClick={() => dismiss.mutate()}
          disabled={dismiss.isPending}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <ol className="my-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {plan.steps.map((item, index) => (
          <li
            key={item.label}
            className={cn(
              'flex items-center gap-2 rounded-md border p-3 text-xs',
              index === plan.next
                ? 'border-accent bg-accent/5 text-text-primary'
                : 'border-border text-text-secondary',
            )}
            aria-current={index === plan.next ? 'step' : undefined}
          >
            <span
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full text-xs',
                item.done
                  ? 'bg-success-muted text-success'
                  : 'bg-surface-raised text-text-secondary',
              )}
            >
              {item.done ? (
                <>
                  <Check aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">Complete</span>
                </>
              ) : (
                index + 1
              )}
            </span>
            {item.label}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="max-w-xl text-[13px] leading-5 text-text-secondary">{next.detail}</p>
        <Button asChild size="sm">
          <Link to={next.to}>
            {next.action}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
      {dismiss.isError && (
        <p role="alert" className="mt-2 text-xs text-danger">
          Could not hide this checklist. Try again.
        </p>
      )}
    </section>
  )
}
