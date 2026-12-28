import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { leadsApi } from '@/api/endpoints/leads'
import type { Lead } from '@/api/types'
import { emailCheckSummary } from '@/lib/lead-verification'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

export function EmailCheckBadge({ lead }: { lead: Lead }) {
  const result = emailCheckSummary(lead)
  if (!result) return <span className="text-xs text-text-muted">No email</span>
  const status = lead.emailVerification?.status
  return (
    <span
      title={result.reason}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-surface-raised px-2 py-1 text-xs font-medium',
        status === 'ready'
          ? 'text-success'
          : status === 'invalid' || status === 'disposable'
            ? 'text-danger'
            : 'text-text-secondary',
      )}
    >
      {result.label}
      {result.score !== null && <span className="tabular-nums">· {result.score}/100</span>}
      <span className="sr-only">{result.reason}</span>
    </span>
  )
}

export function useLeadEmailCheck(scope: string, enabled: boolean) {
  const client = useQueryClient()
  const start = useMutation({
    mutationFn: async (leadIds: number[]) => {
      const job = await leadsApi.verifyEmails(leadIds)
      if (!job?.id)
        throw new Error('Could not confirm the email check. Review recent batches before retrying.')
      return { scope, job }
    },
    retry: false,
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: ['email-verification-jobs', scope] }),
    onError: (error: Error) => toast.error(error.message),
  })
  const initial = enabled && start.data?.scope === scope ? start.data.job : null
  const id = initial?.id
  const progress = useQuery({
    queryKey: ['lead-email-check', scope, id],
    enabled: !!id,
    queryFn: async () => {
      const job = await leadsApi.getEmailCheck(id!)
      if (!job || job.id !== id) throw new Error('Could not confirm progress.')
      return {
        id: job.id,
        status: job.status,
        total: job.total,
        checked: job.checked,
        error: job.error,
      }
    },
    retry: 1,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return query.state.error || status === 'completed' || status === 'failed' ? false : 2500
    },
    meta: { silent: true },
  })
  const job = id ? progress.data || initial : null
  const finished = job?.status === 'completed' || job?.status === 'failed'
  useEffect(() => {
    if (finished) {
      void client.invalidateQueries({ queryKey: ['leads'] })
      void client.invalidateQueries({ queryKey: ['mobile-leads', scope] })
      void client.invalidateQueries({ queryKey: ['email-verification-jobs', scope] })
    }
  }, [client, finished, id, scope])
  const busy = start.isPending || (!!job && !finished)
  const verify = (ids: number[]) => {
    if (enabled && !busy && ids.length > 0 && ids.length <= 20_000) start.mutate(ids)
  }
  const notice = enabled && (job || start.isPending) && (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface px-4 py-3 text-sm"
    >
      {progress.isError ? (
        <>
          <span>Progress unavailable. Your email check may still be running.</span>
          <button className="underline" onClick={() => void progress.refetch()}>
            Check again
          </button>
        </>
      ) : job ? (
        <>
          <span>
            {job.status === 'failed'
              ? job.error || 'Verification stopped'
              : finished
                ? 'Email check complete'
                : 'Checking email addresses'}
          </span>
          <span className="tabular-nums text-text-secondary">
            {job.checked} of {job.total} checked
          </span>
          {!finished && (
            <progress
              aria-label="Email verification"
              value={job.checked}
              max={job.total}
              className="h-2 w-32 accent-accent"
            />
          )}
        </>
      ) : (
        'Starting email check…'
      )}
      {(finished || progress.isError) && (
        <button className="ml-auto text-xs underline" onClick={() => start.reset()}>
          Dismiss
        </button>
      )}
    </div>
  )
  return { verify, busy, notice }
}
