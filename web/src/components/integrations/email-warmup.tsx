import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'

type Settings = {
  enabled: boolean
  initial: number
  increment: number
  ceiling: number
  startHour: number
  endHour: number
  restDays: number[]
}
type Sender = {
  id: number
  email: string
  dailyLimit: number
  sentToday: number
  limit: number
  reason: string | null
  plan: Settings & { startedAt: string | null }
}
type Report = { available: boolean; timezone: string; senders: Sender[] }
const fields = [
  ['initial', 'Starting cap'],
  ['increment', 'Add per active day'],
  ['ceiling', 'Maximum per day'],
  ['startHour', 'Start hour'],
  ['endHour', 'End hour'],
] as const

function Plan({ sender, refresh }: { sender: Sender; refresh: () => Promise<unknown> }) {
  const { startedAt, ...initial } = sender.plan
  const [plan, set] = useState(initial)
  const save = useMutation({
    mutationFn: async () => {
      const response = await api.put<{ saved: boolean }>('/email/warmup/' + sender.id, plan)
      if (!response?.saved) throw new Error('Save could not be confirmed.')
    },
    onSuccess: async () => {
      await refresh()
    },
    retry: false,
    meta: { silent: true },
  })
  return (
    <form
      className="space-y-3 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
      onChange={() => save.reset()}
    >
      <div className="flex flex-wrap justify-between gap-2">
        <strong className="break-all">{sender.email}</strong>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={plan.enabled}
            onChange={(e) => set({ ...plan, enabled: e.target.checked })}
          />{' '}
          Enable warmup
        </label>
      </div>
      <p className="text-xs text-text-secondary">
        {sender.plan.enabled ? 'Warmup active' : 'Warmup off'} · {sender.sentToday} of{' '}
        {sender.limit} today · Account cap {sender.dailyLimit}
        {startedAt &&
          sender.plan.enabled &&
          ' · Started ' + new Date(startedAt).toLocaleDateString()}
      </p>
      {sender.reason && <p className="text-warning">On hold · {sender.reason}</p>}
      <fieldset
        disabled={save.isPending || !plan.enabled}
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 disabled:opacity-60"
      >
        {fields.map(([key, label]) => (
          <label key={key} className="text-xs">
            {label}
            <input
              className="mt-1 block min-h-10 w-full rounded-md border border-border bg-surface px-2 text-sm"
              type="number"
              required
              min={key === 'startHour' ? 0 : 1}
              max={key === 'startHour' ? 23 : key === 'endHour' ? 24 : 10000}
              value={plan[key]}
              onChange={(e) => set({ ...plan, [key]: Number(e.target.value) })}
            />
          </label>
        ))}
        <div className="col-span-full flex flex-wrap gap-3 text-xs">
          Rest days
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
            <label key={day} className="inline-flex gap-1">
              <input
                type="checkbox"
                checked={plan.restDays.includes(index)}
                onChange={(e) =>
                  set({
                    ...plan,
                    restDays: e.target.checked
                      ? [...plan.restDays, index]
                      : plan.restDays.filter((d) => d !== index),
                  })
                }
              />
              {day}
            </label>
          ))}
        </div>
      </fieldset>
      {save.error && (
        <p role="alert" className="text-danger">
          {save.error.message}
        </p>
      )}
      <Button type="submit" disabled={save.isPending} size="sm">
        Save warmup
      </Button>
      {save.isSuccess && (
        <span className="ml-2" role="status">
          Saved
        </span>
      )}
    </form>
  )
}

export function EmailWarmup() {
  const scope = useAuthStore((s) => s.dashboardScope)
  const query = useQuery({
    queryKey: ['warmup', scope],
    queryFn: async () => (await api.get<Report>('/email/warmup')) || null,
    retry: false,
    meta: { silent: true },
  })
  if (query.isError)
    return (
      <button className="text-sm underline" onClick={() => void query.refetch()}>
        Warmup unavailable. Try again
      </button>
    )
  if (!query.data?.available) return null
  return (
    <details className="rounded-xl border border-border bg-surface p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Email warmup</summary>
      <div className="mt-3 space-y-4">
        <p className="text-xs leading-5 text-text-secondary">
          Limits automated email in {query.data.timezone}. No messages are generated. Rest days
          pause growth. A seven-day bounce rate above 2% or complaints at or above 0.3% hold
          automation. Existing account limits still apply. Disabling and re-enabling restarts the
          ramp.
        </p>
        {!query.data.senders.length && <p>Connect a sender first.</p>}
        {query.data.senders.map((s) => (
          <Plan key={s.id} sender={s} refresh={() => query.refetch()} />
        ))}
      </div>
    </details>
  )
}
