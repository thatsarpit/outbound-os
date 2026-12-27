import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Repeat2 } from 'lucide-react'
import { api } from '@/api/client'
import type { Campaign } from '@/api/types'
import { Button } from '@/components/ui'
import { useOnlineStatus } from '@/hooks/use-online-status'

type Sender = {
  id: number
  email: string
  name: string
  reason: string | null
  remaining: number
  count: number
}
type Settings = {
  enabled: boolean
  editable: boolean
  selected: number[]
  total: number
  rows: Sender[]
  revision: string
}
type Review = { token: string; rows: Sender[]; total: number }

const samples = new Map<number, number[]>()
function sample(campaign: Campaign, ids: number[]): Settings {
  const total = campaign.totalLeads || 0
  const rows = ['maya@harbor.example', 'sam@harbor.example', 'sales@harbor.example'].map(
    (email, i) => ({
      id: i + 1,
      email,
      name: ['Maya', 'Sam', 'Sales'][i],
      remaining: [15, 12, 0][i],
      reason: i === 2 ? 'Automation paused.' : null,
      count: ids.includes(i + 1)
        ? Math.floor(total / ids.length) + Number(ids.indexOf(i + 1) < total % ids.length)
        : 0,
    }),
  )
  return {
    enabled: true,
    editable: campaign.status === 'draft',
    revision: campaign.updatedAt,
    rows,
    selected: ids,
    total,
  }
}

export function EmailRotation({
  campaign,
  scope,
  onDirty,
  onChange,
  pending,
}: {
  campaign: Campaign
  scope: string
  onDirty: (dirty: boolean) => void
  onChange: () => Promise<void>
  pending: boolean
}) {
  const demo = scope === 'demo'
  const online = useOnlineStatus()
  const path = '/campaigns/' + campaign.id + '/rotation'
  const [selection, setSelection] = useState<number[] | null>(null)
  const [notice, setNotice] = useState('')
  const settings = useQuery({
    queryKey: ['email-rotation', scope, campaign.id, campaign.updatedAt],
    queryFn: async () =>
      demo ? sample(campaign, samples.get(campaign.id) ?? []) : api.get<Settings>(path),
    retry: false,
    meta: { silent: true },
  })
  const state = settings.data
  const ids = selection ?? state?.selected ?? []
  const payload = { ids, revision: state?.revision }
  const preview = useMutation({
    mutationFn: async () => {
      if (demo) return { ...sample(campaign, ids), token: 'sample' }
      const result = await api.post<Review>(path, payload)
      if (!result?.token) throw new Error('Could not review rotation. Refresh and try again.')
      return result
    },
    retry: false,
  })
  const save = useMutation({
    mutationFn: async () => {
      if (!preview.data?.token) throw new Error('Preview the rotation again.')
      if (demo) {
        samples.set(campaign.id, ids)
        return
      }
      const result = await api.put<{ saved: true }>(path, { ...payload, token: preview.data.token })
      if (!result?.saved) throw new Error('Save unconfirmed. Refresh before continuing.')
    },
    retry: false,
    onSuccess: async () => {
      preview.reset()
      setSelection(null)
      setNotice(
        ids.length ? 'Rotation saved. Review the campaign before launch.' : 'Rotation cleared.',
      )
      await Promise.all([settings.refetch(), onChange()])
      onDirty(false)
    },
    onError: () => {
      preview.reset()
      void settings.refetch()
    },
  })
  if (settings.isError)
    return (
      <button className="text-xs underline" onClick={() => void settings.refetch()}>
        Sender rotation unavailable. Try again
      </button>
    )
  if (!state?.enabled || (!state.editable && !state.selected.length)) return null
  const busy = !online || pending || save.isPending || preview.isPending || settings.isFetching
  const change = (next: number[] | null) => {
    onDirty(next !== null)
    setSelection(next)
    preview.reset()
    save.reset()
    setNotice('')
  }
  const plan = preview.data
  return (
    <details
      className="rounded-lg border border-border bg-surface p-3 text-sm"
      open={state.selected.length > 0 || undefined}
    >
      <summary className="cursor-pointer font-semibold">
        <Repeat2 className="mr-1 inline size-4" aria-hidden />
        Email sender rotation
        <span className="ml-2 text-xs font-normal text-text-secondary">
          {state.selected.length ? state.selected.length + ' senders' : 'Single sender'}
        </span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs leading-5 text-text-secondary">
          {demo ? 'Sample only. ' : ''}
          {state.editable
            ? 'Select 2 to 10 senders in the order you want. Each gets a turn until its available slots run out. Saving replaces the single sender for this campaign.'
            : 'Assignments stay fixed after approval. Cancel the schedule to edit an unstarted draft.'}
        </p>
        {state.editable && campaign.status === 'paused' && (
          <p>
            Saving changes returns this unstarted campaign to draft and clears the old schedule.
          </p>
        )}
        {state.rows
          .filter((row) => state.editable || state.selected.includes(row.id))
          .map((row) => {
            const position = ids.indexOf(row.id)
            return (
              <label
                key={row.id}
                className="flex items-center gap-3 rounded-md border border-border p-2"
              >
                {state.editable && (
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-accent"
                    checked={position >= 0}
                    disabled={busy || (position < 0 && (!!row.reason || ids.length >= 10))}
                    onChange={() =>
                      change(position < 0 ? [...ids, row.id] : ids.filter((id) => id !== row.id))
                    }
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block break-all font-medium">{row.email}</span>
                  <span className="text-xs text-text-secondary">
                    {row.reason || row.remaining + ' slots available'}
                    {row.count > 0 ? ' · ' + row.count + ' assigned' : ''}
                  </span>
                </span>
                {position >= 0 && (
                  <span className="text-xs font-semibold text-text-secondary">#{position + 1}</span>
                )}
              </label>
            )
          })}
        {!state.rows.length && <p>Connect two eligible email senders first.</p>}
        {state.editable && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy || ids.length < 2 || !state.total}
              onClick={() => preview.mutate()}
            >
              Preview split
            </Button>
            {selection !== null && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => change(null)}
              >
                Discard changes
              </Button>
            )}
            {state.selected.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => change([])}
              >
                Clear selection
              </Button>
            )}
            {!ids.length && state.selected.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => preview.mutate()}
              >
                Review removal
              </Button>
            )}
          </div>
        )}
        {plan && (
          <div className="space-y-2 rounded-md bg-surface-raised p-3">
            <strong>
              {ids.length
                ? 'Planned split · ' + plan.total + ' recipients'
                : 'Return to the original sender?'}
            </strong>
            {plan.rows
              .filter((row) => ids.includes(row.id))
              .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
              .map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="break-all">{row.email}</span>
                  <strong>{row.count}</strong>
                </div>
              ))}
            <p className="text-xs text-text-secondary">
              No messages will be sent. The campaign still needs launch approval.
            </p>
            <Button type="button" size="sm" disabled={busy} onClick={() => save.mutate()}>
              {ids.length ? 'Save rotation' : 'Remove rotation'}
            </Button>
          </div>
        )}
        {(save.error || preview.error) && (
          <p role="alert" className="text-sm text-danger">
            {(save.error || preview.error)?.message}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
      </div>
    </details>
  )
}
