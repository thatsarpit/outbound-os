import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChartNoAxesColumn, ChevronDown, Download, RefreshCw } from 'lucide-react'
import { api } from '@/api/client'
import type { Campaign } from '@/api/types'
import { Button } from '@/components/ui'
import { sampleAnalytics } from '@/demo/campaign-analytics'
import { formatCount } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

const groups = {
  sender: 'Sender',
  domain: 'Email domain',
  channel: 'Channel',
  variant: 'Variant',
  day: 'Send day',
}
const metrics = [
  [
    'attempted',
    'Attempted',
    'Contacts with an accepted, failed or unconfirmed attempt. Queued and cancelled work is excluded.',
  ],
  [
    'accepted',
    'Accepted',
    'Provider acceptance, recorded send time or an earlier campaign send record.',
  ],
  ['delivered', 'Delivered', 'Delivery or read confirmation, including matched delivery receipts.'],
  [
    'replied',
    'Replied',
    'Contacts credited with a reply to the campaign who had an accepted send in this group.',
  ],
  [
    'failed',
    'Failed',
    'Contacts with a failed attempt or permanent bounce, even after acceptance.',
  ],
  [
    'unconfirmed',
    'Unconfirmed',
    'Contacts whose submission outcome is unknown. Check provider history before retrying.',
  ],
] as const
type Group = keyof typeof groups
type Row = Record<(typeof metrics)[number][0], number> & { label: string }
export type Report = { timezone: string; total: Row; groups: Record<Group, Row[]> }
const rate = (row: Row) =>
  row.accepted ? ((row.replied / row.accepted) * 100).toFixed(1) + '%' : '—'

function exportCsv(report: Report, id: number) {
  const rows = [
    ['Group', 'Label', ...metrics.map(([, title]) => title), 'Reply rate', 'Workspace timezone'],
  ]
  function append(group: string, row: Row) {
    rows.push([
      group,
      row.label,
      ...metrics.map(([key]) => String(row[key])),
      row.accepted ? rate(row) : '',
      report.timezone,
    ])
  }
  append('Overall', report.total)
  for (const key of Object.keys(groups) as Group[])
    for (const row of report.groups[key]) append(groups[key], row)
  // Sender labels and domains are configurable. Neutralize spreadsheet formulas.
  const escape = (s: string) =>
    '"' + (/^\s*[+=@-]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'
  const csv = rows.map((row) => row.map(escape).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'campaign-' + id + '-analytics.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Results({ report, id }: { report: Report; id: number }) {
  const [group, setGroup] = useState<Group>('sender')
  const [limit, setLimit] = useState(6)
  const rows = report.groups[group]
  if (!report.total.attempted)
    return (
      <p className="text-xs text-text-secondary">
        No completed attempts yet. Refresh after the first submission.
      </p>
    )
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label className="grid gap-1 text-xs text-text-secondary">
          Group by
          <select
            className="min-h-10 rounded-md border border-border bg-surface px-2 text-sm text-text-primary"
            value={group}
            onChange={(e) => {
              setGroup(e.target.value as Group)
              setLimit(6)
            }}
          >
            {Object.entries(groups).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="secondary" onClick={() => exportCsv(report, id)}>
          <Download aria-hidden className="size-3.5" />
          Export CSV
        </Button>
      </div>
      <p className="text-xs leading-5 text-text-secondary">
        {formatCount(report.total.attempted)} unique contacts attempted. Each contact counts once
        per group. Groups can overlap.
      </p>
      {group === 'day' && (
        <p className="text-xs text-text-muted">
          Send day in {report.timezone}. Attempts without a send time use the message creation date.
        </p>
      )}
      {!rows.length && <p className="text-xs text-text-secondary">No email attempts recorded.</p>}
      <ul className="space-y-2">
        {rows.slice(0, limit).map((row) => (
          <li key={row.label} className="rounded-lg border border-border bg-surface p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="break-all text-[13px] font-semibold">{row.label}</h4>
              <span
                className="text-xs tabular-nums text-text-secondary"
                title="Replied divided by accepted contacts."
              >
                <strong className="text-sm text-text-primary">{rate(row)}</strong> reply rate
              </span>
            </div>
            <div aria-hidden className="my-2 h-1.5 overflow-hidden rounded-full bg-border">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: (row.accepted ? (row.replied / row.accepted) * 100 : 0) + '%' }}
              />
            </div>
            <dl className="grid grid-cols-3 gap-2 text-[11px]">
              {metrics.map(([key, title, definition]) => (
                <div key={key} title={definition}>
                  <dt className="text-text-muted">{title}</dt>
                  <dd className="text-sm font-medium tabular-nums">{formatCount(row[key])}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      {rows.length > limit && (
        <Button size="sm" variant="secondary" onClick={() => setLimit(limit + 6)}>
          Show more groups
        </Button>
      )}
      <p className="text-xs leading-5 text-text-secondary">
        Replies belong to the campaign. They may appear for more than one sender or channel. Rates
        use accepted contacts.
      </p>
      <details className="text-xs leading-5 text-text-secondary">
        <summary className="cursor-pointer font-medium">How these numbers work</summary>
        <dl className="mt-1 space-y-1">
          {metrics.map(([key, title, definition]) => (
            <div key={key}>
              <dt className="font-semibold">{title}</dt>
              <dd>{definition}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2">
          The CSV includes all groups. Sender names and domains use current settings. Older records
          may lack sender or channel details.
        </p>
      </details>
    </>
  )
}

export function CampaignAnalytics({ campaign }: { campaign: Campaign }) {
  const { dashboardScope, user } = useAuthStore()
  const [open, setOpen] = useState(false)
  const allowed = user?.role === 'admin' || user?.role === 'manager'
  const demo = dashboardScope === 'demo'
  const query = useQuery({
    queryKey: ['campaign-analytics', dashboardScope, campaign.id, campaign.updatedAt],
    queryFn: async () => {
      if (demo) return sampleAnalytics(campaign)
      const result = await api.get<Report>('/campaigns/' + campaign.id + '/analytics')
      if (!result?.groups || !result.total) throw new Error('Analytics unavailable')
      return result
    },
    enabled: open && allowed,
    retry: false,
    meta: { silent: true },
  })
  if (!allowed) return null
  return (
    <section
      aria-label="Campaign analytics"
      className="rounded-lg border border-border bg-surface-raised p-3"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-9 w-full items-center gap-2 text-left text-sm font-semibold"
      >
        <ChartNoAxesColumn aria-hidden className="size-4" />
        Campaign analytics
        <ChevronDown aria-hidden className={'ml-auto size-4 ' + (open ? 'rotate-180' : '')} />
      </button>
      {open && (
        <div className="mt-2 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-text-muted">
              {demo ? 'Sample data' : 'All recorded attempts'}
            </p>
            <Button
              variant="ghost"
              size="sm"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              Refresh analytics
            </Button>
          </div>
          {query.isError ? (
            <p role="alert" className="text-sm text-danger">
              Analytics unavailable. Refresh to try again.
            </p>
          ) : query.data ? (
            <Results report={query.data} id={campaign.id} />
          ) : (
            <p role="status" className="text-sm">
              Loading analytics…
            </p>
          )}
        </div>
      )}
    </section>
  )
}
