import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChartNoAxesCombined, ChevronDown, RefreshCw } from 'lucide-react'
import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { alertsFor, byDomain, rate, type Sender } from '@/lib/sender-outcomes'
import { useAuthStore } from '@/stores/auth-store'

interface Report {
  days: number
  from: string
  to: string
  senders: Sender[]
  unmatched: number
}

const metrics = [
  ['accepted', 'Accepted'],
  ['delivered', 'Delivered'],
  ['bounced', 'Bounced'],
  ['complaints', 'Complaints'],
  ['unsubscribed', 'Unsubscribed'],
] as const

function Switch({
  choices,
  value,
  onChange,
  label,
}: {
  choices: string[]
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-border bg-bg p-0.5"
    >
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={choice === value}
          onClick={() => onChange(choice)}
          className="min-h-9 rounded-md px-3 text-xs font-medium text-text-secondary aria-pressed:bg-surface aria-pressed:text-text-primary aria-pressed:shadow-sm"
        >
          {choice}
        </button>
      ))}
    </div>
  )
}

export function SenderOutcomes() {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState(7)
  const [view, setView] = useState('Sender')
  const { dashboardScope, user } = useAuthStore()
  const id = useId()
  const report = useQuery({
    queryKey: ['email-outcomes', dashboardScope, days],
    enabled: open && user?.role === 'admin',
    retry: false,
    meta: { silent: true },
    queryFn: async () => {
      const data = await api.get<Report>('/email/outcomes?days=' + days)
      if (data?.days !== days || !Array.isArray(data.senders))
        throw new Error('Report unavailable.')
      return data
    },
  })
  if (user?.role !== 'admin') return null
  const senders = report.data?.senders ?? []
  const rows =
    view === 'Domain' ? byDomain(senders) : senders.map((row) => ({ ...row, name: row.email }))
  const flagged = rows.filter((row) => alertsFor(row).length).length
  return (
    <section className="min-w-0 rounded-xl border border-border bg-surface shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label="Email deliverability"
        className="flex w-full items-center gap-3 p-4 text-left"
        onClick={() => setOpen(!open)}
      >
        <ChartNoAxesCombined size={20} aria-hidden className="shrink-0 text-accent" />
        <span className="flex-1 text-sm font-semibold">
          Email deliverability
          <span className="mt-1 block text-xs font-normal text-text-secondary">
            Compare delivery, bounces and complaints by sender or domain.
          </span>
        </span>
        <ChevronDown size={16} aria-hidden className={open ? 'rotate-180' : ''} />
      </button>
      <div hidden={!open} id={id} className="space-y-4 border-t border-border p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Switch label="Group by" choices={['Sender', 'Domain']} value={view} onChange={setView} />
          <Switch
            label="Reporting period"
            choices={['7 days', '30 days']}
            value={days + ' days'}
            onChange={(v) => setDays(parseInt(v, 10))}
          />
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            disabled={report.isFetching}
            onClick={() => void report.refetch()}
            leftIcon={<RefreshCw size={14} />}
          >
            Refresh
          </Button>
        </div>
        {report.isError ? (
          <p role="alert" className="text-sm text-danger">
            Could not load deliverability. Choose Refresh to try again.
          </p>
        ) : !report.data ? (
          <p role="status" className="text-sm">
            Loading sender activity…
          </p>
        ) : !rows.length ? (
          <p className="text-sm text-text-secondary">
            Connect an email account to see its delivery history here.
          </p>
        ) : (
          <div className="space-y-3">
            <p role="status" className="text-xs text-text-secondary">
              {flagged ? flagged + ' flagged for review' : 'No thresholds exceeded'} · Last {days}{' '}
              days through {new Date(report.data.to).toLocaleString()}
            </p>
            {rows.map((row) => (
              <article key={row.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 flex-1 break-words text-sm font-semibold">{row.name}</h3>
                  {!row.accepted && (
                    <span className="text-xs text-text-secondary">No accepted messages</span>
                  )}
                  {alertsFor(row).map((note) => (
                    <span
                      className="rounded-md bg-warning/10 px-2 py-1 text-xs font-medium text-warning"
                      key={note}
                    >
                      {note}
                    </span>
                  ))}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-3 lg:grid-cols-5">
                  {metrics.map(([key, title]) => (
                    <div key={key}>
                      <dt className="text-xs text-text-secondary">{title}</dt>
                      <dd className="mt-1 flex flex-wrap items-baseline gap-2 text-base font-semibold">
                        {row[key].toLocaleString()}
                        {key !== 'accepted' && (
                          <span className="text-xs font-normal text-text-secondary">
                            {rate(row[key], row.accepted)}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        )}
        {report.data && !report.isError && (
          <div className="space-y-2 text-xs leading-5 text-text-secondary">
            <p>
              {report.data.unmatched.toLocaleString()} unmatched or unlinked events received in this
              period. These are excluded from sender rates.
            </p>
            <details>
              <summary className="cursor-pointer font-medium text-text-primary">
                How to read these numbers
              </summary>
              <p className="mt-2">
                Accepted counts outgoing emails with a send time in the rolling period. Each rate
                uses that count. A message can have multiple outcomes, each counted once. Missing
                delivery receipts leave delivery unconfirmed.
              </p>
              <p className="mt-2">
                Delivered includes read status and linked delivery events. Bounced counts hard
                bounces and invalid addresses. Temporary failures are excluded. Complaints and
                unsubscribes require matched events.
              </p>
              <p className="mt-2">
                Review bounces above 2% or complaints at or above 0.3%. Small samples can exaggerate
                rates. These flags never pause a sender.
              </p>
            </details>
          </div>
        )}
      </div>
    </section>
  )
}
