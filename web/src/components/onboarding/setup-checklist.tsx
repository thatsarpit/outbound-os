import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, X } from 'lucide-react'
import { onboardingApi, onboardingStatusQuery } from '@/api/endpoints/onboarding'
import { useCampaignProgress } from './campaign-progress'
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
  const queryClient = useQueryClient()
  const statusQuery = useQuery({
    ...onboardingStatusQuery,
    enabled: canSetUp,
    refetchOnMount: 'always',
  })
  const status = statusQuery.data
  const progress = useCampaignProgress(canSetUp && !!status && !status.dismissed)
  const dismiss = useMutation({
    mutationFn: () => onboardingApi.dismiss(true),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: onboardingStatusQuery.queryKey }),
  })

  if (!canSetUp || status?.dismissed) return null
  if (statusQuery.isError)
    return (
      <Button asChild variant="secondary" size="sm">
        <Link to="/setup?step=campaign">Check first campaign setup</Link>
      </Button>
    )
  if (!status || progress.isPending) return null
  if (progress.isError)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-4 text-sm">
        <span>Could not check first campaign progress.</span>
        <Button size="sm" variant="secondary" onClick={() => void progress.refetch()}>
          Check again
        </Button>
      </div>
    )
  if (!progress.data || progress.data.hasLaunch || progress.data.campaign?.reviewedAt) return null
  const plan = firstCampaign({
    profile: status.steps.profile,
    leads: progress.data.leads,
    leadSource: status.steps.leadSource,
    whatsappConfigured: status.channels.whatsapp ? progress.data.whatsapp : 0,
    emailVerified: status.channels.email ? progress.data.email : 0,
    latest: progress.data.campaign ? { id: progress.data.campaign.id, status: 'draft' } : undefined,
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
          <Link to={plan.next === 3 ? next.to + '&setup=campaign' : next.to}>
            {next.action}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
      <Link className="mt-3 inline-block text-xs text-accent underline" to="/setup?step=campaign">
        See channel checks and review progress
      </Link>
      {dismiss.isError && (
        <p role="alert" className="mt-2 text-xs text-danger">
          Could not hide this checklist. Try again.
        </p>
      )}
    </section>
  )
}
