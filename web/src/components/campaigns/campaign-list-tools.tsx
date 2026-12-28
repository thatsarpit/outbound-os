import { CalendarClock, CircleAlert, MessageSquare, Search, Send, Users } from 'lucide-react'
import type { Campaign } from '@/api/types'
import { cn, formatCount } from '@/lib/utils'
import {
  normalizeStatus,
  num,
  percent,
  STATUS_META,
  type CampaignStatusKey,
} from './campaign-shared'

const statuses = ['all', 'draft', 'scheduled', 'running', 'paused', 'completed'] as const

export type CampaignFilter = 'all' | CampaignStatusKey

export function readCampaignStatus(value: string | null): CampaignFilter {
  return statuses.find((status) => status === value) ?? 'all'
}

export function CampaignFilters({
  status,
  search,
  onStatus,
  onSearch,
}: {
  status: CampaignFilter
  search: string
  onStatus: (value: CampaignFilter) => void
  onSearch: (value: string) => void
}) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div
        role="group"
        aria-label="Filter by campaign status"
        className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface-raised p-1 sm:flex"
      >
        {statuses.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={status === value}
            className={cn(
              'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-focus sm:px-2.5 md:min-h-8',
              status === value
                ? 'bg-surface text-text-primary shadow-sm ring-1 ring-border'
                : 'text-text-secondary hover:text-text-primary',
            )}
            onClick={() => onStatus(value)}
          >
            {value !== 'all' && (
              <span
                aria-hidden="true"
                className={cn('size-1.5 shrink-0 rounded-full', STATUS_META[value].dot)}
              />
            )}
            {value === 'all' ? 'All' : STATUS_META[value].label}
          </button>
        ))}
      </div>
      <label className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-text-muted focus-within:ring-2 focus-within:ring-focus lg:w-64">
        <Search aria-hidden="true" className="size-4 shrink-0" />
        <input
          type="search"
          aria-label="Search campaigns by name"
          placeholder="Search campaigns by name"
          maxLength={150}
          className="min-w-0 flex-1 bg-transparent py-2 text-base text-text-primary placeholder:text-text-muted focus:outline-none sm:text-sm"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
      </label>
    </div>
  )
}

export function CampaignStatusSummary({
  counts,
  campaigns,
}: {
  counts?: Record<string, number>
  campaigns: Campaign[]
}) {
  const totals = { draft: 0, running: 0, scheduled: 0, paused: 0, completed: 0 }
  if (counts) {
    for (const [key, value] of Object.entries(counts)) totals[normalizeStatus(key)] += num(value)
  } else {
    for (const item of campaigns) totals[normalizeStatus(item.status)]++
  }
  return (
    <span className="hidden sm:inline">
      {statuses
        .flatMap((key) => {
          if (key === 'all' || !totals[key]) return []
          const label =
            key === 'draft' && totals[key] !== 1 ? 'drafts' : STATUS_META[key].label.toLowerCase()
          return [formatCount(totals[key]) + ' ' + label]
        })
        .join(' · ')}
    </span>
  )
}

export function CampaignOutcomes({
  audience,
  accepted,
  replies,
  failed,
}: {
  audience: number
  accepted: number
  replies: number
  failed: number
}) {
  const metrics = [
    { label: 'Audience', value: audience, icon: Users, detail: 'Campaign memberships' },
    { label: 'Accepted', value: accepted, icon: Send, detail: 'By provider' },
    {
      label: 'Replies',
      value: replies,
      icon: MessageSquare,
      detail: accepted
        ? percent(replies, accepted).toFixed(1) + '% reply rate'
        : 'No reply rate yet',
    },
    {
      label: 'Failed',
      value: failed,
      icon: CircleAlert,
      detail: failed ? 'Check flagged rows' : 'No failures recorded',
      warn: failed > 0,
    },
  ]
  return (
    <dl
      aria-label="Campaign outcomes"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4"
    >
      {metrics.map(({ label, value, icon: Icon, detail, warn }) => (
        <div key={label} className="min-w-0 bg-surface p-3 lg:px-5 lg:py-4">
          <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
            <Icon aria-hidden="true" className={cn('size-3.5', warn && 'text-danger')} />
            {label}
          </dt>
          <dd
            className={cn(
              'mt-1 break-words text-2xl font-semibold tracking-tight tabular-nums',
              warn ? 'text-danger' : 'text-text-primary',
            )}
          >
            {formatCount(value)}
          </dd>
          <dd className="mt-0.5 text-xs text-text-muted">{detail}</dd>
        </div>
      ))}
    </dl>
  )
}

function scheduleTime(campaign: Campaign) {
  if (!campaign.scheduledAt || !campaign.scheduleTimezone) return 'View schedule'
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: campaign.scheduleTimezone,
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(campaign.scheduledAt))
  } catch {
    return 'View schedule'
  }
}

export function CampaignHint({ campaign }: { campaign: Campaign }) {
  const status = normalizeStatus(campaign.status)
  const failed = num(campaign.failedCount)
  const hint =
    status === 'scheduled'
      ? scheduleTime(campaign)
      : status === 'paused'
        ? campaign.scheduleError
          ? 'Review schedule'
          : 'Review before resuming'
        : status === 'draft'
          ? num(campaign.totalLeads)
            ? 'Review launch'
            : 'Prepare audience'
          : ''
  if (!failed && !hint && !campaign.description) return null
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-secondary">
      {failed > 0 && (
        <span className="inline-flex items-center gap-1 font-medium text-danger">
          <CircleAlert className="size-3 shrink-0" aria-hidden="true" />
          {formatCount(failed)} failed
        </span>
      )}
      {hint && (
        <span
          className={cn('inline-flex items-center gap-1', status === 'paused' && 'text-warning')}
        >
          {status === 'scheduled' && (
            <CalendarClock className="size-3 shrink-0" aria-hidden="true" />
          )}
          {hint}
        </span>
      )}
      {!hint && !failed && <span className="truncate">{campaign.description}</span>}
    </span>
  )
}
