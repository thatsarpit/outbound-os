import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { useState } from 'react'
import { ArrowUpRight, ChevronDown, ListChecks } from 'lucide-react'
import type { Lead } from '@/api/types'
import { qualityLabels, reviewLeadPage, type QualityIssue } from '@/lib/lead-quality'
import { cn } from '@/lib/utils'

export function LeadQuality({
  leads,
  onOpen,
  loadedList = false,
}: {
  loadedList?: boolean
  leads: Lead[]
  onOpen: (lead: Lead) => void
}) {
  const [filter, setFilter] = useState<QualityIssue | 'all'>('all')
  const { isEnabled, loading, isError } = useWorkspaceChannels()
  const checks = {
    email: isEnabled('email'),
    phone: isEnabled('whatsapp') || isEnabled('imessage'),
  }
  if (loading || isError) return null
  const { counts, rows } = reviewLeadPage(leads, checks)
  const active = filter !== 'all' && counts[filter] ? filter : 'all'
  const visible = active === 'all' ? rows : rows.filter((row) => row.issues.includes(active))
  const choices = { all: 'All gaps', ...qualityLabels }
  return (
    <details className="group rounded-lg border border-border bg-surface text-sm">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <ListChecks aria-hidden className="size-4 text-text-secondary" />
        <span className="font-medium">Data quality</span>
        <span className="text-xs text-text-secondary">
          {rows.length} of {leads.length}{' '}
          {loadedList ? (leads.length === 1 ? 'loaded lead' : 'loaded leads') : 'on this page'}{' '}
          {rows.length === 1 ? 'has gaps' : 'have gaps'}
        </span>
        <ChevronDown aria-hidden className="ml-auto size-4 group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-border px-4 py-3">
        <p className="text-xs leading-5 text-text-secondary">
          {rows.length
            ? loadedList
              ? 'Open a lead to review its details. Use the desktop view to edit contact fields.'
              : 'Open a lead to review its details. Use Edit lead to add missing details.'
            : 'No missing contact details for the channels you use.'}{' '}
          These checks do not verify delivery or consent.
        </p>
        {!!rows.length && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Review data gaps">
              {(Object.keys(choices) as (QualityIssue | 'all')[])
                .filter((key) => key === 'all' || key === 'company' || checks[key])
                .map((key) => (
                  <button
                    type="button"
                    key={key}
                    disabled={key !== 'all' && !counts[key]}
                    aria-pressed={active === key}
                    onClick={() => setFilter(key)}
                    className={cn(
                      'rounded-md border px-3 py-2 text-xs font-medium transition-colors disabled:opacity-60',
                      active === key
                        ? 'border-accent bg-accent-muted text-text-primary'
                        : 'border-border text-text-secondary hover:bg-surface-raised',
                    )}
                  >
                    {choices[key]}{' '}
                    <span className="ml-1 tabular-nums">
                      {key === 'all' ? rows.length : counts[key]}
                    </span>
                  </button>
                ))}
            </div>
            <ul
              className="max-h-56 divide-y divide-border overflow-auto"
              aria-label="Leads to review"
            >
              {visible.map(({ lead, issues }) => (
                <li key={lead.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(lead)}
                    className="flex min-h-11 w-full items-center gap-3 rounded px-1 py-2 text-left hover:bg-surface-raised focus-visible:outline-offset-[-2px]"
                  >
                    <span className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-3">
                      <span className="block truncate font-medium">
                        {lead.name}{' '}
                        <span className="text-xs font-normal text-text-muted">#{lead.id}</span>
                      </span>
                      <span className="text-xs text-text-secondary">
                        {issues.map((key) => qualityLabels[key]).join(' · ')}
                      </span>
                    </span>
                    <ArrowUpRight className="size-4 shrink-0 text-text-muted" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </details>
  )
}
