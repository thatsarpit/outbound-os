import { useEffect, useState } from 'react'
import {
  ArrowUpDown,
  ChevronRight,
  Clock3,
  MailOpen,
  MessageSquareText,
  UserRoundMinus,
} from 'lucide-react'
import type { InboxThreadSummary } from '@/api/types'
import { getChannel } from '@/lib/channels'
import { cn } from '@/lib/utils'

const filters = [
  { id: 'all', label: 'All replies', Icon: MessageSquareText },
  { id: 'hour', label: '1h or more', Icon: Clock3 },
  { id: 'unread', label: 'Unread', Icon: MailOpen },
  { id: 'unassigned', label: 'Unassigned', Icon: UserRoundMinus },
] as const

type Focus = (typeof filters)[number]['id']

function waitLabel(minutes: number | null) {
  if (minutes === null) return 'Time unknown'
  if (minutes < 1) return '<1m'
  if (minutes < 60) return minutes + 'm'
  const hours = Math.floor(minutes / 60)
  if (hours >= 24)
    return Math.floor(hours / 24) + 'd' + (hours % 24 ? ' ' + (hours % 24) + 'h' : '')
  return hours + 'h ' + (minutes % 60) + 'm'
}

function summarize(thread: InboxThreadSummary, now: number) {
  // A delivery report or an unsuccessful send can be newer than the last
  // customer message. Neither resets the time a person has waited.
  const at = Date.parse(thread.lastInboundAt || '')
  const age =
    Number.isFinite(at) && at <= now + 30_000 ? Math.max(0, Math.floor((now - at) / 60_000)) : null
  const unassigned =
    thread.assignmentState === 'unassigned' ||
    (!thread.assignmentState &&
      !thread.assignedToId &&
      !thread.assignedMemberKey &&
      !thread.assignedMember)
  const owner = unassigned
    ? 'Unassigned'
    : thread.assignmentState === 'assigned_to_me'
      ? 'Assigned to me'
      : thread.assignedMember?.name || 'Assigned'
  return {
    thread,
    age,
    owner,
    at: age === null ? null : at,
    matches: { all: true, hour: age !== null && age >= 60, unread: thread.unread, unassigned },
  }
}

export function ReplyQueue({
  threads,
  onOpen,
  scope,
  focus,
  onFocusChange,
  latest,
  onOrderChange,
  compact = false,
}: {
  threads: InboxThreadSummary[]
  onOpen: (thread: InboxThreadSummary) => void
  scope: string
  focus: string | null
  onFocusChange: (value: Focus) => void
  latest: boolean
  onOrderChange: (latest: boolean) => void
  compact?: boolean
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  const active = filters.find((item) => item.id === focus)?.id ?? 'all'
  const pending = threads
    .filter((thread) => thread.replyNeeded)
    .map((thread) => summarize(thread, now))
  const rows = pending
    .filter((row) => row.matches[active])
    .sort((a, b) => {
      if (a.at === null || b.at === null) return Number(a.at === null) - Number(b.at === null)
      return latest ? b.at - a.at : a.at - b.at
    })

  return (
    <section
      aria-label="Reply queue"
      className={cn(
        'min-w-0 rounded-xl border border-border bg-surface',
        !compact && 'flex-1 overflow-y-auto',
      )}
    >
      <div className={compact ? 'p-3' : 'p-5 xl:p-6'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            className={cn(
              'font-semibold tracking-tight text-text-primary',
              compact ? 'text-base' : 'text-xl',
            )}
          >
            Reply queue
          </h2>
          <label className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
            <ArrowUpDown className="size-3.5" aria-hidden="true" />
            <select
              aria-label="Sort by customer message time"
              className={cn(
                'rounded-md border border-border bg-surface px-2 focus-visible:outline-focus',
                compact ? 'min-h-11' : 'min-h-8',
              )}
              value={latest ? 'latest' : 'oldest'}
              onChange={(event) => onOrderChange(event.target.value === 'latest')}
            >
              <option value="oldest">Oldest first</option>
              <option value="latest">Newest first</option>
            </select>
          </label>
        </div>
        <p className="mt-1 text-xs leading-5 text-text-secondary">
          {scope} · Time since the last customer message
        </p>
        <div
          role="group"
          aria-label="Focus replies"
          className={cn(
            'grid grid-cols-2',
            compact ? 'mt-2 gap-1 min-[360px]:grid-cols-4' : 'mt-5 gap-2 min-[1152px]:grid-cols-4',
          )}
        >
          {filters.map(({ id, label, Icon }) => (
            <button
              type="button"
              key={id}
              aria-pressed={id === active}
              onClick={() => onFocusChange(id)}
              className={cn(
                'min-w-0 rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-focus',
                compact ? 'px-0.5 py-2' : 'p-2.5 text-left xl:p-3',
                id === active
                  ? 'border-accent bg-accent text-accent-fg'
                  : 'border-border text-text-secondary hover:bg-surface-raised',
              )}
            >
              <span
                className={cn(
                  'flex items-center gap-1 font-semibold tabular-nums',
                  compact ? 'justify-center text-lg' : 'justify-between text-2xl',
                )}
              >
                {pending.filter((row) => row.matches[id]).length}
                {!compact && <Icon className="size-4 opacity-70" aria-hidden="true" />}
              </span>
              <span
                className={cn('block font-medium leading-4', compact ? 'text-[11px]' : 'text-xs')}
              >
                {label}
              </span>
            </button>
          ))}
        </div>
      </div>
      <p role="status" className="sr-only">
        {rows.length} matching conversations in the reply queue. {scope}.
      </p>
      {rows.length > 0 ? (
        <ul role="list" className="divide-y divide-border-subtle border-t border-border">
          {rows.map(({ thread, owner, age, at, matches }) => {
            const channel = getChannel(thread.channel)
            const name = thread.leadName || thread.name || 'Unknown'
            return (
              <li key={thread.leadId}>
                <button
                  type="button"
                  onClick={() => onOpen(thread)}
                  className={cn(
                    'group flex w-full items-start gap-3 text-left hover:bg-surface-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
                    compact ? 'p-3' : 'px-5 py-4 xl:px-6',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 grid shrink-0 place-items-center rounded-lg',
                      compact ? 'size-8' : 'size-10',
                      channel.bg,
                      channel.text,
                    )}
                  >
                    <channel.icon aria-hidden="true" className={compact ? 'size-4' : 'size-5'} />
                    <span className="sr-only">Latest activity via {channel.label}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm">
                      <span className="truncate font-semibold text-text-primary">{name}</span>
                      {thread.unread && (
                        <span className="size-1.5 shrink-0 rounded-full bg-focus">
                          <span className="sr-only">Unread</span>
                        </span>
                      )}
                      <span
                        className={cn(
                          'ml-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium tabular-nums',
                          matches.hour ? 'bg-warning-muted text-warning' : 'text-text-secondary',
                        )}
                      >
                        <Clock3 className="size-3" aria-hidden="true" />
                        <span className="sr-only">Last customer message age</span>
                        {waitLabel(age)}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-text-muted">
                      {thread.leadCompany ? thread.leadCompany + ' · ' : ''}
                      {owner}
                    </span>
                    <span className="mt-1 line-clamp-2 break-words text-[13px] leading-5 text-text-secondary">
                      {at !== null && Date.parse(thread.lastMessageAt) > at && (
                        <span className="font-medium">Later activity · </span>
                      )}
                      {thread.lastMessagePreview || thread.lastMessage || 'Open conversation'}
                    </span>
                  </span>
                  {!compact && (
                    <ChevronRight
                      className="size-4 shrink-0 self-center text-text-muted group-hover:text-accent"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="border-t border-border p-5 text-center text-sm text-text-secondary">
          <p>No matches among these conversations.</p>
          {active !== 'all' && (
            <button
              type="button"
              className="min-h-11 font-medium text-accent underline"
              onClick={() => onFocusChange('all')}
            >
              Show all replies
            </button>
          )}
        </div>
      )}
    </section>
  )
}
