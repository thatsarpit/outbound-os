import { useState } from 'react'
import { workspaceId } from '@/lib/workspace-path'
import { dismissed, dismissalDuration, dismissalKey } from '@/lib/health-dismissal'
import { campaignsApi } from '@/api/endpoints/campaigns'
import { ConfirmDialog } from '@/components/ui/dialog'
import { toast } from '@/stores/toast-store'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react'
import { systemApi } from '@/api/endpoints/system'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

const labels: Record<string, string> = {
  whatsapp: 'WhatsApp', email: 'Email', sms: 'SMS', imessage: 'iMessage', telegram: 'Telegram',
}

function PauseCampaigns({ ids }: { ids: number[] }) {
  const [pending, setPending] = useState<number[]>([])
  const client = useQueryClient()
  const pause = useMutation({
    mutationFn: async (affected: number[]) => {
      for (const id of affected) await campaignsApi.pause(id)
    },
    onSuccess: () => toast.success('Affected campaigns paused'),
    onError: () => toast.error('Some campaigns could not be paused. Check running campaigns.'),
    meta: { silent: true },
    onSettled: async () => {
      setPending([])
      await Promise.all(['campaigns', 'campaign-detail', 'system-health'].map(key =>
        client.invalidateQueries({ queryKey: [key] })))
    },
  })
  return (
    <>
      <button className="font-medium underline" type="button" onClick={() => setPending(ids)}>
        Pause campaigns
      </button>
      <ConfirmDialog
        open={pending.length > 0}
        onOpenChange={open => { if (!open && !pause.isPending) setPending([]) }}
        title="Pause affected campaigns?"
        description={`This pauses ${pending.length} campaign${pending.length === 1 ? '' : 's'} across all their channels. Messages already in progress may finish.`}
        confirmLabel="Pause campaigns"
        destructive
        isLoading={pause.isPending}
        onConfirm={() => pause.mutate(pending)}
      />
    </>
  )
}

export function SystemHealthBanner() {
  const { dashboardScope, isManagerOrAbove, hasCapability } = useAuthStore()
  const canConfigure = hasCapability('page.settings')
  const [snoozed, setSnoozed] = useState<Record<string, number>>({})
  function dismiss(key: string) {
    const until = Date.now() + dismissalDuration
    try { localStorage.setItem(key, String(until)) } catch { /* Session only */ }
    setSnoozed(current => ({ ...current, [key]: until }))
  }
  const canViewHealth = isManagerOrAbove()
  const { data, isError, refetch } = useQuery({
    queryKey: ['system-health', dashboardScope],
    enabled: canViewHealth,
    queryFn: () => systemApi.getHealth(),
    refetchInterval: 60_000,
    staleTime: 30_000,
    // Background widget — never surface its own fetch errors as toasts.
    meta: { silent: true },
  })

  if (!canViewHealth) return null
  if (isError)
    return (
      <div
        role="status"
        className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-surface px-4 py-3 text-sm"
      >
        <span className="text-text-secondary">
          System status could not be checked. The last result may be out of date.
        </span>
        <button
          type="button"
          onClick={() => void refetch()}
          className="rounded-md px-2 py-1 font-medium text-text-primary hover:bg-surface-raised"
        >
          Retry check
        </button>
      </div>
    )

  const health = data?.health
  const recovery = data?.recovery
  const recoveredAtMs = recovery?.lastRecoveryAt ? new Date(recovery.lastRecoveryAt).getTime() : 0
  const isRecentRecovery = recoveredAtMs > 0 && Date.now() - recoveredAtMs < 10 * 60_000

  if (recovery?.running) {
    return (
      <div className="mb-4 rounded-md border border-accent/30 bg-accent/8 px-4 py-3">
        <div className="flex items-center gap-3">
          <RefreshCw className="h-5 w-5 shrink-0 animate-spin text-accent" />
          <div>
            <p className="text-sm font-semibold text-text-primary">
              Recovering after restart or wake
            </p>
            <p className="text-xs leading-5 text-text-secondary">
              Reconciling every outreach channel that was interrupted.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (
    (!health || health.overall === 'ok' || health.issues.length === 0) &&
    recovery?.lastRecoveryStatus === 'ok' &&
    isRecentRecovery
  ) {
    const reconciled = recovery.summary?.reconciliation
    const repaired =
      (reconciled?.whatsappQueued || 0) +
      (reconciled?.emailQueued || 0) +
      (reconciled?.imessageQueued || 0)
    if (!repaired) return null
    return (
      <div className="mb-4 rounded-md border border-success/30 bg-success-muted/25 px-4 py-3">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
          <div>
            <p className="text-sm font-semibold text-success">Automation resumed successfully</p>
            <p className="text-xs leading-5 text-text-secondary">
              Repaired {repaired} channel queue{repaired === 1 ? '' : 's'} left over from the last
              restart.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (!health || health.overall === 'ok' || health.issues.length === 0) return null

  const visible = health.issues.map(issue => ({
    issue, key: dismissalKey(workspaceId, dashboardScope, issue),
  })).filter(({ issue, key }) => !labels[issue.area] || !dismissed(key, snoozed, Date.now()))
  if (!visible.length) return null
  const isDown = visible.some(({ issue }) => issue.severity === 'down')

  return (
    <div
      role="alert"
      className={cn(
        'mb-4 rounded-md border px-4 py-3',
        isDown ? 'border-danger/40 bg-danger-muted/40' : 'border-warning/40 bg-warning-muted/40',
      )}
    >
      <div className="flex items-start gap-3">
        {isDown ? (
          <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
        ) : (
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        )}
        <div className="min-w-0">
          <p className={cn('text-sm font-semibold', isDown ? 'text-danger' : 'text-warning')}>
            {isDown ? 'Action needed' : 'Needs attention'}
          </p>
          <ul className="mt-1 space-y-2">
            {visible.map(({ issue, key }) => {
              const channel = labels[issue.area]
              const review = issue.code === 'delivery_failed'
              const destination = review ? '/delivery?channel=' + issue.area
                : canConfigure && issue.area === 'email' ? '/integrations/email/defaults'
                : canConfigure && issue.area === 'whatsapp' ? '/integrations/whatsapp/configure'
                : '/integrations/' + issue.area
              return (
                <li key={key} className="text-xs leading-5 text-text-secondary">
                  <span className="font-medium text-text-primary">
                    {channel || issue.area.charAt(0).toUpperCase() + issue.area.slice(1)} ·{' '}
                  </span>
                  {issue.message}
                  {channel && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-text-primary">
                      <Link className="font-medium underline" to={destination}>
                        {review ? 'Review failures' : 'Fix ' + (issue.area === 'email' ? 'email' : channel)}
                      </Link>
                      {!!issue.campaignIds?.length && <PauseCampaigns ids={issue.campaignIds} />}
                      {!!issue.sequenceCount && (
                        <Link className="underline" to="/campaigns?view=sequences">Review sequences</Link>
                      )}
                      {canConfigure && (
                        <Link className="underline" to="/settings/channels">
                          Don’t use {channel}? Turn it off
                        </Link>
                      )}
                      <button type="button" onClick={() => dismiss(key)} className="underline">
                        Dismiss for 7 days
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}
