import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  CheckCircle2,
  Inbox,
  ListTodo,
  RefreshCw,
  Send,
  type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { inboxApi } from '@/api/endpoints/inbox'
import { tasksApi } from '@/api/endpoints/tasks'
import { Button } from '@/components/ui/button'
import { cn, formatCount } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

const queueOptions = {
  retry: 1,
  refetchInterval: 60_000,
  refetchOnWindowFocus: true,
  meta: { silent: true },
}

// Missing totals on older API versions must not look like an empty queue.
function queueCount(value?: number) {
  if (value === undefined || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Queue total unavailable.')
  return value
}

function QueueLink({
  icon: Icon,
  title,
  href,
  count,
  detail,
  failed,
  urgent,
}: {
  icon: LucideIcon
  title: string
  href: string
  count: number | undefined
  detail: string
  failed: boolean
  urgent?: boolean
}) {
  return (
    <Link
      to={href}
      className="group flex min-w-0 flex-1 items-center gap-3 p-3 hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-focus"
    >
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-lg',
          failed || urgent
            ? 'bg-warning-muted text-warning'
            : count === 0
              ? 'bg-success-muted text-success'
              : 'bg-info-muted text-info',
        )}
      >
        {count === 0 && !failed ? (
          <CheckCircle2 className="size-5" aria-hidden />
        ) : (
          <Icon className="size-5" aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <strong className="text-xl font-semibold tracking-tight tabular-nums">
            {failed || count === undefined ? '—' : formatCount(count)}
          </strong>
          <span className="text-sm font-medium">{title}</span>
        </span>
        <span className="block text-xs leading-5 text-text-secondary">
          {failed ? 'Count unavailable. Open queue' : count === undefined ? 'Checking…' : detail}
        </span>
      </span>
      <ArrowUpRight
        aria-hidden
        className="size-4 shrink-0 text-text-muted group-hover:text-text-primary"
      />
    </Link>
  )
}

export function WorkQueues() {
  const scope = useAuthStore((state) => state.dashboardScope)
  const canReadInbox = useAuthStore((s) => s.hasCapability('page.inbox'))
  const canReadTasks = useAuthStore((s) => s.hasCapability('page.leads'))
  const canReview = useAuthStore(
    (s) => s.hasCapability('page.campaigns') && ['admin', 'manager'].includes(s.user?.role ?? ''),
  )
  const inbox = useQuery({
    ...queueOptions,
    queryKey: ['inbox-threads', 'overview', scope],
    queryFn: async () =>
      queueCount((await inboxApi.listThreads({ state: 'needs_reply', limit: 1 }))?.total),
    enabled: canReadInbox,
  })
  const tasks = useQuery({
    ...queueOptions,
    queryKey: ['workspace-tasks', scope, 'overview'],
    queryFn: async () => {
      const result = await tasksApi.listTeamTasks({
        scope: 'workspace',
        due: 'today',
        limit: 1,
      })
      return {
        today: queueCount(result?.total),
        overdue: queueCount(result?.overdueCount),
        pending: queueCount(result?.pendingCount),
      }
    },
    enabled: canReadTasks,
  })
  const delivery = useQuery({
    ...queueOptions,
    queryKey: ['delivery-review', scope, 'overview'],
    queryFn: async () => {
      const { counts } = await inboxApi.deliveryReview('attention', '', 1)
      return {
        attention: queueCount(counts.attention),
        failed: queueCount(counts.failed),
        unconfirmed: queueCount(counts.unconfirmed),
      }
    },
    enabled: canReview,
  })
  const queues = [canReadInbox && inbox, canReadTasks && tasks, canReview && delivery]
  if (!queues.some(Boolean)) return null
  const refreshing = queues.some((q) => q && q.isFetching)
  const overdue = tasks.data?.overdue ?? 0
  const today = tasks.data?.today ?? 0
  return (
    <section
      className="rounded-xl border border-border bg-surface shadow-sm"
      aria-label="Work queues"
    >
      <div className="flex items-center justify-between gap-2 rounded-t-xl border-b border-border bg-surface-raised/60 py-2 pl-4 pr-2">
        <h2 className="text-sm font-semibold">Work queues</h2>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={refreshing}
          onClick={() => queues.forEach((q) => q && void q.refetch())}
        >
          <RefreshCw
            className={cn('size-3.5', refreshing && 'motion-safe:animate-spin')}
            aria-hidden
          />
          Refresh queues
        </Button>
      </div>
      <div className="flex flex-col divide-y divide-border p-1 md:flex-row md:divide-x md:divide-y-0">
        {canReadInbox && (
          <QueueLink
            icon={Inbox}
            title="Needs reply"
            href="/inbox"
            count={inbox.data}
            failed={inbox.isError}
            detail={inbox.data ? 'Review conversations' : 'Inbox caught up'}
          />
        )}
        {canReadTasks && (
          <QueueLink
            icon={ListTodo}
            title="Open tasks"
            href="/tasks"
            count={tasks.data?.pending}
            failed={tasks.isError}
            urgent={overdue > 0}
            detail={
              tasks.data?.pending
                ? formatCount(overdue) + ' overdue · ' + formatCount(today) + ' due today'
                : 'No pending follow-ups'
            }
          />
        )}
        {canReview && (
          <QueueLink
            icon={Send}
            title="Delivery review"
            href="/delivery"
            count={delivery.data?.attention}
            failed={delivery.isError}
            urgent={!!delivery.data?.attention}
            detail={
              delivery.data?.attention
                ? formatCount(delivery.data.failed) +
                  ' failed · ' +
                  formatCount(delivery.data.unconfirmed) +
                  ' unconfirmed'
                : 'No delivery issues to review'
            }
          />
        )}
      </div>
    </section>
  )
}
