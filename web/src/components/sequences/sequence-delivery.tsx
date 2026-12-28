import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CalendarClock, RefreshCw } from 'lucide-react'
import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useOnlineStatus } from '@/hooks/use-online-status'
import type { PlannedStep, SequenceDraft } from '@/lib/sequences'
import { useAuthStore } from '@/stores/auth-store'

type Delivery = {
  id: number
  version: number
  lead: { name: string }
  dueAt: string
  stepIndex: number
  status: string
  reason: string | null
}
type Listing = {
  enabled: boolean
  email: { id: number; email: string }[]
  whatsapp: { id: number; name: string }[]
  entries: Delivery[]
  stats: {
    stepIndex: number
    channel: string
    accepted: number
    delivered: number
    replied: number
    optedOut: number
  }[]
}
type Preview = {
  reviewToken: string
  sender: string
  signature?: string
  recipients: { leadId: number; name: string; steps: (PlannedStep & { destination: string })[] }[]
}
type Props = {
  available: boolean
  selectionVersion: number
  draft: SequenceDraft
  leadIds: number[]
  timezone: string
  blocked: boolean
  setBusy: (busy: boolean) => void
  clearSelection: () => void
}

const field = 'mt-1 block min-h-11 w-full rounded-md border border-border bg-surface px-2 text-sm'

const metrics = [
  ['accepted', 'Accepted'],
  ['delivered', 'Delivered'],
  ['replied', 'Replies'],
  ['optedOut', 'Opt-outs'],
] as const

function StepOutcomes({ stats }: { stats: Listing['stats'] }) {
  return (
    <details className="rounded-lg border border-border px-3">
      <summary className="cursor-pointer py-3 font-medium">Delivery by step</summary>
      <p className="pb-3 text-xs leading-5 text-text-secondary">
        Accepted counts provider submissions. Delivery needs a receipt. Replies and opt-outs
        occurred after the latest accepted step and may have another cause.
      </p>
      <table className="mb-3 hidden w-full text-right text-xs tabular-nums sm:table">
        <caption className="sr-only">Delivery by step</caption>
        <thead className="text-text-secondary">
          <tr>
            <th scope="col" className="py-2 text-left font-medium">
              Step
            </th>
            {metrics.map(([key, label]) => (
              <th scope="col" key={key} className="font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stats.map((row) => (
            <tr key={row.stepIndex} className="border-t border-border">
              <th scope="row" className="py-2 text-left font-medium">
                {row.stepIndex + 1} · {row.channel === 'email' ? 'Email' : 'WhatsApp'}
              </th>
              {metrics.map(([key]) => (
                <td key={key}>{row[key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ol className="text-xs sm:hidden">
        {stats.map((row) => (
          <li key={row.stepIndex} className="space-y-2 border-t border-border py-3">
            <strong>
              Step {row.stepIndex + 1} · {row.channel === 'email' ? 'Email' : 'WhatsApp'}
            </strong>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
              {metrics.map(([key, label]) => (
                <div key={key} className="flex justify-between gap-1">
                  <dt className="text-text-secondary">{label}</dt>
                  <dd className="tabular-nums">{row[key]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
    </details>
  )
}

export function SequenceDelivery({
  available,
  selectionVersion,
  draft,
  leadIds,
  timezone,
  blocked,
  setBusy,
  clearSelection,
}: Props) {
  const { dashboardScope, user } = useAuthStore()
  const demo = dashboardScope === 'demo'
  const online = useOnlineStatus()
  const path = '/sequences/' + draft.id + '/delivery'
  const [emailId, setEmailId] = useState('')
  const [whatsappId, setWhatsappId] = useState('')
  const [variant, setVariant] = useState('A')
  const [confirmed, setConfirmed] = useState(false)
  const [notice, setNotice] = useState('')
  const usesEmail = draft.steps.some((step) => step.channel === 'email')
  const usesWhatsApp = draft.steps.some((step) => step.channel === 'whatsapp')
  const manager = user?.role === 'admin' || user?.role === 'manager'
  const listing = useQuery({
    queryKey: ['sequence-delivery', dashboardScope, draft.id, draft.version],
    queryFn: () => api.get<Listing>(path),
    enabled: online && manager,
    retry: false,
    meta: { silent: true },
  })
  const payload = {
    version: draft.version,
    leadIds,
    variant,
    ...(usesEmail && { emailId: Number(emailId) }),
    ...(usesWhatsApp && { whatsappId: Number(whatsappId) }),
  }
  const selection = JSON.stringify([selectionVersion, payload])
  const preview = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      if (!available) throw new Error('Connect a sender for each step first.')
      const result = await api.post<Preview>(path + '/preview', payload)
      if (
        !result?.reviewToken ||
        result.recipients?.length !== leadIds.length ||
        result.recipients.some(
          (row, i) => row.leadId !== leadIds[i] || row.steps.length !== draft.steps.length,
        )
      )
        throw new Error('Delivery preview is incomplete. Refresh and try again.')
      return { ...result, selection }
    },
  })
  const plan = preview.data?.selection === selection ? preview.data : undefined
  const write = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (entry: Delivery | null) => {
      if (!online || blocked) throw new Error('Reconnect and review delivery again.')
      if (entry) {
        const result = await api.post<{ ok: boolean }>(path + '/' + entry.id + '/stop', {
          version: entry.version,
        })
        if (!result?.ok) throw new Error('Could not confirm the stop. Refresh delivery status.')
        return 'Delivery stopped.'
      }
      if (!available || !plan || !confirmed) throw new Error('Preview and approve the current selection.')
      const result = await api.post<{ count: number }>(path + '/approve', {
        ...payload,
        reviewToken: plan.reviewToken,
      })
      if (result?.count !== leadIds.length)
        throw new Error('Refresh delivery status before trying again.')
      clearSelection()
      return demo ? 'Sample scheduled. No messages will be sent.' : 'Delivery scheduled.'
    },
    onMutate: () => {
      setBusy(true)
      setNotice('')
    },
    onSuccess: (message) => setNotice(message),
    onSettled: async () => {
      setConfirmed(false)
      preview.reset()
      await listing.refetch()
      setBusy(false)
    },
  })
  function reset() {
    setConfirmed(false)
    setNotice('')
    write.reset()
    preview.reset()
  }
  if (!manager) return null
  if (listing.isError && !listing.data)
    return (
      <p role="alert" className="text-sm text-danger">
        Delivery status unavailable.{' '}
        <button type="button" className="underline" onClick={() => void listing.refetch()}>
          Retry
        </button>
      </p>
    )
  if (!listing.data?.enabled) return null
  const { email, whatsapp, entries, stats } = listing.data
  const pending = preview.isPending || write.isPending || blocked
  const disabled = pending || !online || listing.isError || listing.isFetching
  const ready =
    available && leadIds.length > 0 &&
    (!usesEmail || email.some((row) => row.id === Number(emailId))) &&
    (!usesWhatsApp || whatsapp.some((row) => row.id === Number(whatsappId)))
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const error = preview.error || write.error || listing.error
  return (
    <section className="min-w-0 space-y-3 border-t border-border pt-4 text-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <CalendarClock aria-hidden className="size-4" />
          Automated delivery
        </h2>
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || !online || listing.isFetching}
          onClick={() => {
            reset()
            void listing.refetch()
          }}
        >
          <RefreshCw aria-hidden className="size-3.5" /> Refresh delivery
        </Button>
      </div>
      {available && (
        <>
          <p className="text-xs leading-5 text-text-secondary">
            {demo
              ? 'Demo only. Scheduling here sends nothing and resets on reload.'
              : 'Approving schedules real messages. A due step may send immediately.'}{' '}
            Select leads in Audience above. Skip the manual queue for these leads.
          </p>
          <fieldset
            disabled={pending}
            className="grid min-w-0 gap-3 text-xs font-medium sm:grid-cols-3"
            onChange={reset}
          >
            {usesEmail && (
              <label className="min-w-0">
                Email sender
                <select className={field} value={emailId} onChange={(e) => setEmailId(e.target.value)}>
                  <option value="">{email.length ? 'Choose a sender' : 'No verified sender'}</option>
                  {email.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.email}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {usesWhatsApp && (
              <label className="min-w-0">
                WhatsApp sender
                <select
                  className={field}
                  value={whatsappId}
                  onChange={(e) => setWhatsappId(e.target.value)}
                >
                  <option value="">{whatsapp.length ? 'Choose a sender' : 'No outreach sender'}</option>
                  {whatsapp.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {usesEmail && (
              <label className="min-w-0">
                Email subject
                <select className={field} value={variant} onChange={(e) => setVariant(e.target.value)}>
                  <option value="A">Subject A</option>
                  <option value="B">Subject B when available</option>
                </select>
              </label>
            )}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              disabled={disabled || !ready}
              pending={preview.isPending}
              onClick={() => {
                reset()
                preview.mutate()
              }}
            >
              Preview delivery
            </Button>
            <span className="text-xs text-text-secondary">
              {leadIds.length} selected · v{draft.version}
            </span>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error.message}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {available && plan && (
        <div className="space-y-3 border-t border-border pt-3">
          <p className="font-medium">From {plan.sender}</p>
          {plan.signature && (
            <p className="whitespace-pre-wrap text-xs">Email signature · {plan.signature}</p>
          )}
          <p className="text-xs text-text-secondary">
            Estimated times in {timezone}. Sending windows and limits may delay steps.
          </p>
          <div className="max-h-[32rem] space-y-2 overflow-y-auto">
            {plan.recipients.map((row, i) => (
              <details
                key={row.leadId}
                open={i === 0}
                className="rounded-lg border border-border px-3"
              >
                <summary className="cursor-pointer py-3 font-medium">
                  {row.name} · #{row.leadId} · {row.steps.length} steps
                </summary>
                <ol className="divide-y divide-border">
                  {row.steps.map((step, index) => (
                    <li key={index} className="space-y-1 py-3">
                      <p className="text-xs text-text-secondary">
                        {index + 1} · {step.channel === 'email' ? 'Email' : 'WhatsApp'} ·{' '}
                        {clock.format(new Date(step.dueAt))}
                      </p>
                      <p>To {step.destination}</p>
                      <p className="font-medium">
                        {step.channel === 'email'
                          ? step.subject
                          : step.templateName + ' · ' + step.language}
                      </p>
                      <p className="whitespace-pre-wrap">{step.body}</p>
                    </li>
                  ))}
                </ol>
              </details>
            ))}
          </div>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={disabled || !ready}
              className="mt-0.5 size-4 shrink-0"
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I approve {demo ? 'this simulation' : 'automated sending'} for{' '}
            {leadIds.length === 1
              ? 'the selected lead'
              : 'all ' + leadIds.length + ' selected leads'}{' '}
            and every step shown.
          </label>
          <Button disabled={disabled || !confirmed || !ready} onClick={() => write.mutate(null)}>
            {demo ? 'Schedule sample' : 'Schedule delivery'}
          </Button>
        </div>
      )}
      {!!entries.length && (
        <div className="border-t border-border pt-3">
          <h3 className="font-medium">Delivery status · {timezone}</h3>
          <ul className="max-h-72 divide-y divide-border overflow-y-auto">
            {entries.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p>
                    {item.lead.name} · #{item.id} ·{' '}
                    <span className="capitalize">{item.status}</span>
                  </p>
                  <p className="text-xs leading-5 text-text-secondary">
                    Step {item.stepIndex + 1} of {draft.steps.length}
                    {item.status === 'scheduled' && ' · ' + clock.format(new Date(item.dueAt))}
                  </p>
                  {item.reason && <p className="text-xs">{item.reason}</p>}
                </div>
                {item.status === 'scheduled' && (
                  <Button
                    variant="secondary"
                    disabled={disabled}
                    onClick={() => {
                      if (window.confirm('Stop remaining deliveries for ' + item.lead.name + '?'))
                        write.mutate(item)
                    }}
                  >
                    Stop
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {available && !!stats?.length && <StepOutcomes stats={stats} />}
    </section>
  )
}
