import { SequenceDelivery } from './sequence-delivery'
import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { api } from '@/api/client'
import { leadsApi } from '@/api/endpoints/leads'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useOnlineStatus } from '@/hooks/use-online-status'
import { useWorkspaceTimezone } from '@/hooks/use-workspace-timezone'
import type { Entry, PlannedStep, Recipient, SequenceDraft } from '@/lib/sequences'
import { useAuthStore } from '@/stores/auth-store'

type Preview = { reviewToken: string; recipients: Recipient[] }
type Picked = { id: number; name: string }
const limit = 25
const grid = 'grid min-w-0 items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'
const row = 'flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-raised'
const list = 'max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border'
const alert = 'text-sm text-danger'

function Message({ step, zone }: { step: PlannedStep; zone: string }) {
  const email = step.channel === 'email'
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(step.dueAt))
  return (
    <div className="space-y-2 rounded-lg bg-surface-raised p-3 text-xs leading-5">
      <div className="flex flex-wrap justify-between gap-1">
        <strong>{email ? 'Email' : 'WhatsApp'}</strong>
        <time dateTime={step.dueAt} className="text-text-secondary">
          {time} · {zone}
        </time>
      </div>
      {email ? (
        <div className="font-medium">
          <p>
            {step.subjectB ? 'Subject A' : 'Subject'} · {step.subject}
          </p>
          {step.subjectB && <p>Subject B · {step.subjectB}</p>}
        </div>
      ) : (
        <p>
          {step.templateName} · {step.language}
        </p>
      )}
      <p className="whitespace-pre-wrap border-t border-border pt-2 text-sm">{step.body}</p>
    </div>
  )
}

export function SequenceReview({ draft, available }: { draft: SequenceDraft; available: boolean }) {
  const { dashboardScope, user } = useAuthStore()
  if (user?.role !== 'admin' && user?.role !== 'manager') return null
  return (
    <Review
      key={JSON.stringify([dashboardScope, draft.id, draft.version])}
      scope={dashboardScope}
      available={available}
      draft={draft}
    />
  )
}

function Review({ draft, scope, available }: { draft: SequenceDraft; scope: string; available: boolean }) {
  const path = '/sequences/' + draft.id
  const online = useOnlineStatus()
  const { timezone } = useWorkspaceTimezone()
  const [deliveryBusy, setDeliveryBusy] = useState(false)
  const [selectionVersion, setSelectionVersion] = useState(0)
  const [tab, setTab] = useState(available ? 'audience' : 'queue')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Picked[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const [leadId, setLeadId] = useState<number>()
  const [entryId, setEntryId] = useState<number>()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const leads = useQuery({
    queryKey: ['sequence-leads', scope, query],
    queryFn: () => leadsApi.getLeads({ search: query || undefined, limit, page: 1 }),
    enabled: online && tab === 'audience',
    retry: false,
    meta: { silent: true },
  })
  const queue = useQuery({
    queryKey: ['sequence-queue', scope, draft.id, draft.version],
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await api.post<{ entries: Entry[] }>(path + '/queue/sync', {})
      if (!Array.isArray(result?.entries)) throw new Error('Could not load the queue.')
      return result.entries
    },
    enabled: online,
    retry: false,
    meta: { silent: true },
  })
  const entries = queue.data ?? []
  const active = entries.filter((item) => item.status === 'active')
  const current = entries.find((item) => item.id === entryId) ?? active[0] ?? entries[0]
  const queueBusy = queue.isFetching || queue.isError
  const due = current && Date.parse(current.dueAt) <= now
  const payload = { version: draft.version, leadIds: picked.map((item) => item.id) }
  const preview = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async () => {
      if (!available) throw new Error('Connect a sender for each step first.')
      const result = await api.post<Preview>(path + '/preview', payload)
      const ids = new Set(payload.leadIds)
      if (
        !result?.reviewToken ||
        !Array.isArray(result.recipients) ||
        !result.recipients.every((item) => ids.delete(item.leadId)) ||
        ids.size
      )
        throw new Error('The preview did not match the selection. Preview again.')
      return result
    },
    onSuccess: (result) =>
      setLeadId(result.recipients.find((item) => !item.reasons.length)?.leadId),
  })
  const recipients = preview.data?.recipients ?? []
  const eligible = recipients.filter((item) => !item.reasons.length).length
  const recipient = recipients.find((item) => item.leadId === leadId) ?? recipients[0]
  const write = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (action: 'enroll' | 'review' | 'stop') => {
      if (!online) throw new Error('Reconnect to continue.')
      if (action !== 'stop' && !available) throw new Error('Connect a sender for each step first.')
      if (action === 'enroll') {
        if (!confirmed || !preview.data || !eligible)
          throw new Error('Preview and confirm the audience first.')
        const result = await api.post<{ count: number }>(path + '/enroll', {
          ...payload,
          reviewToken: preview.data.reviewToken,
        })
        if (result?.count !== eligible) throw new Error('Check the queue before trying again.')
      } else {
        const result = await api.post<{ ok: boolean }>(path + '/queue/' + current.id, {
          version: current.version,
          action,
        })
        if (!result?.ok) throw new Error('Refresh the queue before trying again.')
      }
    },
    onSuccess: (_, action) => {
      if (action === 'enroll') {
        setSelectionVersion((value) => value + 1)
        setPicked([])
        setSearch('')
        setEntryId(undefined)
        setTab('queue')
      } else {
        setEntryId(current.id)
      }
    },
    onSettled: () => {
      preview.reset()
      setConfirmed(false)
      return queue.refetch().then(() => setNow(Date.now()))
    },
  })
  const busy = preview.isPending || write.isPending || deliveryBusy
  const disabled = busy || !online
  const change = (next: Picked[]) => {
    setSelectionVersion((value) => value + 1)
    setPicked(next)
    setConfirmed(false)
    preview.reset()
    write.reset()
  }
  return (
    <section className="min-w-0 space-y-3 rounded-xl border border-border bg-surface p-4 text-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Manual review · v{draft.version}</h2>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || queue.isFetching}
          onClick={() => {
            setNow(Date.now())
            preview.reset()
            setConfirmed(false)
            write.reset()
            void queue.refetch()
          }}
        >
          <RefreshCw aria-hidden className="size-3.5" /> Refresh
        </Button>
      </div>
      <p className="text-xs leading-5 text-text-secondary">
        Queue steps for a person to review. Nothing is sent. Provider and delivery checks are not
        run.
        {active.length > 0 && ' Finish or stop active reviews to edit this draft.'}
      </p>
      {!online && <p role="status">Reconnect to preview or update the queue.</p>}
      {queue.error && (
        <p role="alert" className={alert}>
          {queue.error.message}
        </p>
      )}
      {write.error && (
        <p role="alert" className={alert}>
          {write.error.message}
        </p>
      )}
      {!available && <p role="status" className="rounded-lg border border-border p-3 text-sm text-text-secondary">
        A channel in this sequence is unavailable. Reconnect it or edit the steps to add new leads.
        You can still stop pending reviews and deliveries.
      </p>}
      <Tabs
        value={tab}
        onValueChange={(next) => {
          setTab(next)
          setConfirmed(false)
          setNow(Date.now())
        }}
      >
        <TabsList className="max-w-full" aria-label="Manual review">
          <TabsTrigger className="px-2 text-xs sm:text-sm" disabled={busy || !available} value="audience">
            Audience
          </TabsTrigger>
          <TabsTrigger className="px-2 text-xs sm:text-sm" disabled={busy} value="queue">
            Manual queue{queue.data && ' · ' + active.length + ' active'}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="audience" className={grid}>
          <div className="min-w-0 space-y-2">
            <Input
              type="search"
              label="Search leads"
              placeholder="Name, company or phone"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {leads.isError ? (
              <p role="alert" className={alert}>
                Could not load leads.{' '}
                <button type="button" className="underline" onClick={() => void leads.refetch()}>
                  Retry
                </button>
              </p>
            ) : query !== search.trim() || leads.isPending ? (
              <p role="status">{online && 'Loading leads…'}</p>
            ) : !leads.data.data.length ? (
              <p>No matches.</p>
            ) : (
              <div className={list}>
                {leads.data.data.map(({ id, name, company }) => {
                  const checked = picked.some((item) => item.id === id)
                  return (
                    <label key={id} className={row}>
                      <input
                        type="checkbox"
                        checked={checked}
                        className="size-4 shrink-0"
                        disabled={disabled || (!checked && picked.length >= limit)}
                        onChange={() =>
                          change(
                            checked
                              ? picked.filter((item) => item.id !== id)
                              : [...picked, { id, name }],
                          )
                        }
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {name || 'Lead'} · #{id}
                        </span>
                        {company && (
                          <span className="block truncate text-xs text-text-muted">{company}</span>
                        )}
                      </span>
                    </label>
                  )
                })}
              </div>
            )}
            {leads.data && leads.data.total > limit && (
              <p className="text-xs text-text-secondary">
                First 25 matches. Refine the search to find others.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs">
                {picked.length} of {limit} selected
              </span>
              {!!picked.length && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => change([])}>
                  Clear
                </Button>
              )}
              <Button
                pending={preview.isPending}
                disabled={disabled || !picked.length}
                onClick={() => {
                  write.reset()
                  setConfirmed(false)
                  preview.mutate()
                }}
              >
                Preview audience
              </Button>
            </div>
            {preview.error && (
              <p role="alert" className={alert}>
                {preview.error.message}
              </p>
            )}
          </div>
          {recipient ? (
            <div className="min-w-0 space-y-3">
              <p className="font-medium">
                {eligible} eligible · {recipients.length - eligible} excluded
              </p>
              <select
                aria-label="Preview lead"
                className="min-h-11 w-full rounded-md border border-border bg-surface px-2"
                value={recipient.leadId}
                onChange={(e) => setLeadId(Number(e.target.value))}
              >
                {recipients.map((item) => (
                  <option key={item.leadId} value={item.leadId}>
                    {item.name || 'Lead'} · #{item.leadId} ·{' '}
                    {item.reasons.length ? 'Excluded' : 'Eligible'}
                  </option>
                ))}
              </select>
              {recipient.reasons.length ? (
                <p className="text-warning">{recipient.reasons.join(' · ')}</p>
              ) : (
                <div className="max-h-80 space-y-2 overflow-y-auto" key={recipient.leadId}>
                  {recipient.steps.map((step, i) => (
                    <Message key={i} step={step} zone={timezone} />
                  ))}
                </div>
              )}
              {eligible > 0 && (
                <>
                  <label className="flex items-start gap-2 text-xs leading-5">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0"
                      checked={confirmed}
                      disabled={disabled}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    I confirm all {eligible} eligible {eligible === 1 ? 'lead' : 'leads'} for manual
                    review only.
                  </label>
                  <Button
                    disabled={disabled || !confirmed}
                    pending={write.isPending}
                    onClick={() => write.mutate('enroll')}
                  >
                    Create review queue
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-border p-4 text-xs leading-5 text-text-secondary">
              Select up to 25 leads and preview eligibility, personalized messages and review times.
              {picked.length > 0 && (
                <p className="mt-2">
                  {picked.map((item) => item.name || '#' + item.id).join(' · ')}
                </p>
              )}
            </div>
          )}
        </TabsContent>
        <TabsContent value="queue">
          {entries.length > 0 && (
            <details className="mb-3 rounded-lg border border-border px-3">
              <summary className="cursor-pointer py-3 font-medium">Step progress</summary>
              <p className="pb-2 text-xs leading-5 text-text-secondary">
                Manual reviews only. No delivery data. Waiting and stopped counts apply to the
                current step.
              </p>
              <table className="mb-2 w-full text-right text-xs tabular-nums">
                <thead className="text-text-secondary">
                  <tr>
                    <th scope="col" className="text-left">
                      Step
                    </th>
                    <th scope="col">Reviewed</th>
                    <th scope="col">Waiting</th>
                    <th scope="col">Stopped</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {draft.steps.map((step, index) => {
                    const reviewed = entries.filter(
                      (item) => item.status === 'completed' || item.stepIndex > index,
                    )
                    const waiting = entries.filter(
                      (item) => item.status === 'active' && item.stepIndex === index,
                    )
                    const stopped = entries.filter(
                      (item) => item.status === 'stopped' && item.stepIndex === index,
                    )
                    return (
                      <tr key={index}>
                        <th scope="row" className="py-2 text-left font-medium">
                          {index + 1}
                          <span className="hidden sm:inline">
                            {' '}
                            · {available ? step.channel === 'email' ? 'Email' : 'WhatsApp' : 'Unavailable'}
                          </span>
                        </th>
                        <td>{reviewed.length}</td>
                        <td>{waiting.length}</td>
                        <td>{stopped.length}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </details>
          )}
          {!current ? (
            <p>{queue.isPending ? 'Loading queue…' : !queue.error && 'No entries yet.'}</p>
          ) : (
            <div className={grid}>
              <div className={list}>
                {entries.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={row + ' aria-pressed:bg-accent-muted'}
                    disabled={busy}
                    aria-pressed={item.id === current.id}
                    onClick={() => setEntryId(item.id)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {item.name || 'Lead'} · #{item.leadId}
                    </span>
                    <span className="text-xs capitalize">
                      {item.status === 'active' && Date.parse(item.dueAt) <= now
                        ? 'Due'
                        : item.status}
                    </span>
                  </button>
                ))}
              </div>
              <div className="min-w-0 space-y-3">
                <p className="font-medium">
                  {current.name || 'Lead'} · #{current.leadId}
                </p>
                <p className="text-xs text-text-secondary">
                  {current.status === 'completed' ? current.stepCount : current.stepIndex} of{' '}
                  {current.stepCount} reviewed · {current.status}
                </p>
                {current.reason && <p>{current.reason}</p>}
                {current.status === 'active' && current.step && (
                  <>
                    {available && <Message step={current.step} zone={timezone} />}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={disabled || !available || queueBusy || !due}
                        onClick={() => write.mutate('review')}
                      >
                        Mark reviewed
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={disabled || queueBusy}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Stop manual review for this lead? Remaining steps will be skipped.',
                            )
                          )
                            write.mutate('stop')
                        }}
                      >
                        Stop enrollment
                      </Button>
                    </div>
                    {Date.parse(current.dueAt) > now && (
                      <p className="text-xs text-text-secondary">
                        This step can be reviewed when due.
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>
      <SequenceDelivery
        available={available}
        selectionVersion={selectionVersion}
        draft={draft}
        leadIds={payload.leadIds}
        timezone={timezone}
        blocked={preview.isPending || write.isPending}
        setBusy={setDeliveryBusy}
        clearSelection={() => change([])}
      />
    </section>
  )
}
