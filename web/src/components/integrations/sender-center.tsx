import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, ArrowDown, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useOnlineStatus } from '@/hooks/use-online-status'
import { useAuthStore } from '@/stores/auth-store'

type Channel = 'email' | 'whatsapp'
type Sender = {
  id: number
  channel: Channel
  name: string
  provider: string
  paused: boolean
  revision: string
  reason: string | null
  dailyLimit: number
  dailyUsed: number
  hourlyLimit: number
  hourlyUsed: number
  sharedRemaining: number | null
  warmup: boolean
  accepted: number
  delivered: number
  bounced: number | null
  complaints: number | null
}
type Report = {
  available: true
  senders: Sender[]
  orderRevisions: Record<Channel, string>
  configuredOrder: Record<Channel, boolean>
  timezone: string
  workspacePaused: boolean
}
type Order = { channel: Channel; ids: number[]; revision: string }
const endpoint = '/email/sender-center'
const channels = { email: 'Email', whatsapp: 'WhatsApp' } as const

export function SenderCenter() {
  const scope = useAuthStore((s) => s.dashboardScope)
  const admin = useAuthStore((s) => s.user?.role === 'admin')
  const { isEnabled } = useWorkspaceChannels()
  const active = Object.keys(channels).filter(isEnabled)
  return admin && active.length
    ? <Panel key={scope + ':' + active.join(',')} scope={scope} active={active} />
    : null
}

function Panel({ scope, active }: { scope: string; active: string[] }) {
  const client = useQueryClient()
  const online = useOnlineStatus()
  const [order, setOrder] = useState<Order | null>(null)
  const [review, setReview] = useState<Sender | null>(null)
  const report = useQuery({
    queryKey: ['sender-center', scope],
    queryFn: async () => {
      const value = await api.get<Report | { available: false }>(endpoint)
      if (!value || typeof value.available !== 'boolean')
        throw new Error('Sender details are unavailable.')
      return value
    },
    refetchInterval: 60000,
    enabled: online,
    retry: false,
    meta: { silent: true },
  })
  const save = useMutation({
    mutationFn: async (change: Sender | Order) => {
      const sorting = 'ids' in change
      const result = await api.put<{ saved: true }>(
        endpoint + '/' + change.channel + '/' + (sorting ? 'order' : change.id),
        {
          revision: change.revision,
          ...(sorting ? { ids: change.ids } : { paused: !change.paused }),
        },
      )
      if (!result?.saved) throw new Error('Refresh before trying again.')
      return sorting
        ? channels[change.channel] + ' priority saved.'
        : change.paused
          ? 'Automatic outreach resumed for this sender.'
          : 'Automatic outreach paused for this sender.'
    },
    onSettled: async () => {
      setReview(null)
      setOrder(null)
      await Promise.all([
        report.refetch(),
        client.invalidateQueries({ queryKey: ['campaign-preflight', scope] }),
        client.invalidateQueries({ queryKey: ['sequence-delivery', scope] }),
      ])
    },
    retry: false,
    networkMode: 'always',
    meta: { silent: true },
  })
  if (report.isError)
    return (
      <Button variant="secondary" onClick={() => void report.refetch()}>
        Sender center unavailable. Retry
      </Button>
    )
  if (!report.data?.available) return null
  const data = report.data
  const busy = save.isPending || !online
  const stale = order && order.revision !== data.orderRevisions[order.channel]
  const action = review?.paused ? 'Resume' : 'Pause'
  return (
    <section
      aria-label="Sender center"
      className="space-y-4 rounded-xl border border-border bg-surface p-4 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Sender center</h2>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || report.isFetching}
          onClick={() => void report.refetch()}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          Refresh senders
        </Button>
      </div>
      <p className="text-xs leading-5 text-text-secondary">
        Set priority for automatic outreach within eligible pools. Pauses leave manual replies and
        system mail available. Day limits use {data.timezone}. Outcomes cover the past seven days.
      </p>
      {scope === 'demo' && (
        <p className="text-xs text-text-secondary">Sample controls reset on reload.</p>
      )}
      {data.workspacePaused && <p className="text-warning">Workspace outreach is paused.</p>}
      {save.error && (
        <p role="alert" className="text-danger">
          {save.error.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-success">
          {save.data}
        </p>
      )}
      {Object.entries(channels).map(([key, label]) => {
        if (!active.includes(key)) return null
        const channel = key as Channel
        const rows = data.senders.filter((sender) => sender.channel === channel)
        const draft = order?.channel === channel ? order : null
        const list =
          draft && !stale ? draft.ids.map((id) => rows.find((item) => item.id === id)!) : rows
        const move = (index: number, direction: number) => {
          const ids = list.map((s) => s.id)
          const [item] = ids.splice(index, 1)
          ids.splice(index + direction, 0, item)
          save.reset()
          setOrder({ channel, ids, revision: data.orderRevisions[channel] })
        }
        const locked = busy || (!!order && !draft) || !!stale
        return (
          <div className="space-y-2" key={channel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium">
                {label} · {rows.length}
              </h3>
              <Link
                className="text-xs font-medium underline underline-offset-2"
                to={'/integrations/' + channel}
              >
                Manage {label}
              </Link>
            </div>
            {!list.length ? (
              <p className="text-xs text-text-secondary">Connect a sender to view usage here.</p>
            ) : (
              <ol className="divide-y divide-border rounded-lg border border-border">
                {list.map((row, index) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3"
                  >
                    <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs tabular-nums text-text-muted">{index + 1}</span>
                        <strong className="font-medium">{row.name}</strong>
                        <span
                          className={
                            row.paused || row.reason
                              ? 'text-xs text-warning'
                              : 'text-xs text-success'
                          }
                        >
                          {row.paused ? 'Paused' : row.reason ? 'Limited' : 'Ready'}
                        </span>
                      </div>
                      <p className="text-xs text-text-secondary">
                        <span className="capitalize">{row.provider}</span> · {row.dailyUsed}/
                        {row.dailyLimit} today · {row.hourlyUsed}/{row.hourlyLimit} last hour
                        {row.warmup && ' · Warmup active'}
                        {row.sharedRemaining !== null &&
                          ' · ' + row.sharedRemaining + ' shared sends left'}
                      </p>
                      <p className="text-xs text-text-secondary">
                        {row.accepted} accepted · {row.delivered} delivered
                        {channel === 'email' &&
                          ' · ' + row.bounced + ' bounced · ' + row.complaints + ' complaints'}
                      </p>
                      {row.reason && <p className="text-xs text-warning">{row.reason}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {list.length > 1 && (
                        <>
                          <Button
                            variant="secondary"
                            aria-label={'Move earlier ' + row.name}
                            size="sm"
                            disabled={locked || index === 0}
                            onClick={() => move(index, -1)}
                          >
                            <ArrowUp className="size-4" />
                          </Button>
                          <Button
                            variant="secondary"
                            aria-label={'Move later ' + row.name}
                            size="sm"
                            disabled={locked || index === list.length - 1}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown className="size-4" />
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy || !!order}
                        aria-label={(row.paused ? 'Resume ' : 'Pause ') + row.name}
                        onClick={() => {
                          save.reset()
                          setReview(row)
                        }}
                      >
                        {row.paused ? 'Resume' : 'Pause'}
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {rows.length > 1 && (
              <p className="text-xs text-text-secondary">
                {draft
                  ? stale
                    ? 'Settings changed. Discard this order and try again.'
                    : 'Priority changes are unsaved.'
                  : data.configuredOrder[channel]
                    ? 'Saved priority shown.'
                    : 'Default selection applies until you save a priority.'}
              </p>
            )}
            {draft && (
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || !!stale} size="sm" onClick={() => save.mutate(draft)}>
                  Save {label} priority
                </Button>
                <Button
                  disabled={save.isPending}
                  size="sm"
                  variant="secondary"
                  onClick={() => setOrder(null)}
                >
                  Discard
                </Button>
              </div>
            )}
          </div>
        )
      })}
      <ConfirmDialog
        open={!!review}
        title={action + ' automated outreach?'}
        tone={review?.paused ? 'primary' : 'warning'}
        body={
          <span className="[overflow-wrap:anywhere]">
            {review?.name} ·{' '}
            {review?.paused
              ? 'Eligible pending outreach may resume. Other limits and workspace pauses still apply.'
              : 'Messages already submitted cannot be recalled. Manual replies and system mail stay available.'}
          </span>
        }
        confirmLabel={action + ' automation'}
        busy={save.isPending}
        disableConfirm={!online}
        onConfirm={() => {
          if (review) save.mutate(review)
        }}
        onClose={() => setReview(null)}
      />
    </section>
  )
}
