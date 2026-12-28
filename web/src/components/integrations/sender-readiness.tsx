import { useMutation } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react'
import type { ReactNode } from 'react'
import { api } from '@/api/client'
import type { SystemHealthIssue } from '@/api/endpoints/system'
import type { EmailAccount } from '@/api/types'
import { senderReadiness, type SenderDomainRecords } from '@/lib/sender-readiness'
import { formatRelativeTime } from '@/lib/utils'

const names = { found: 'Found', missing: 'Missing', unknown: 'Unconfirmed', partial: '1 of 2' }

function Check({
  label,
  passed,
  blocked,
  children,
}: {
  label: string
  passed?: boolean
  blocked?: boolean
  children: ReactNode
}) {
  const Icon = blocked ? CircleAlert : passed ? CircleCheck : CircleDashed
  return (
    <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
      <dt className="inline-flex items-center gap-2 text-text-secondary">
        <Icon
          className={blocked ? 'text-danger' : passed ? 'text-success' : 'text-text-muted'}
          size={15}
          aria-hidden
        />
        {label}
      </dt>
      <dd className={blocked ? 'text-danger font-medium' : 'font-medium'}>{children}</dd>
    </div>
  )
}

export function SenderReadiness({
  account,
  issues,
  canConfigure,
}: {
  account: EmailAccount
  issues?: SystemHealthIssue[]
  canConfigure: boolean
}) {
  const records = useMutation({
    mutationFn: () => api.get<SenderDomainRecords>(`/email/accounts/${account.id}/domain-records`),
    retry: false,
  })
  const state = senderReadiness(account, issues, records.data || undefined)
  const disabled = !account.enabled
  const domain = state.domain
  const received = state.received
  return (
    <section className="mb-4 space-y-3 text-xs leading-5" aria-label="Sender checks">
      <div className="rounded-md border border-border bg-surface-raised px-3 py-2" role="status">
        <h3 className="font-semibold">
          {disabled ? 'Sender paused' : state.blocked ? 'Sending blocked' : 'Sender checks'}
        </h3>
        <p className="text-text-secondary">{state.next}</p>
      </div>
      <dl className="space-y-2">
        <Check label="Connection" passed={state.connected} blocked={!disabled && !state.connected}>
          {disabled ? 'Paused' : state.connected ? 'Checked' : 'Needs review'}
        </Check>
        <Check label="Provider activation" blocked={state.blocked}>
          {state.blocked ? 'Blocked' : 'Unconfirmed'}
        </Check>
        <Check label="Domain records" passed={state.published}>
          {canConfigure && !disabled && account.status === 'verified' ? (
            <button
              type="button"
              className="font-medium text-accent underline underline-offset-2"
              disabled={records.isPending}
              onClick={() => records.mutate()}
            >
              {records.isPending ? 'Checking…' : domain ? 'Check again' : 'Check records'}
            </button>
          ) : (
            'Unconfirmed'
          )}
        </Check>
      </dl>
      {records.isError && (
        <p role="alert" className="text-danger">
          Domain check unavailable. Please try again.
        </p>
      )}
      {domain && (
        <div className="space-y-2 border-l-2 border-border pl-3 text-text-secondary" role="status">
          <p className="break-all">
            {domain.domain} · Checked {formatRelativeTime(domain.checkedAt)}
          </p>
          <dl className="grid grid-cols-2 gap-2">
            {(['mx', 'spf', 'dkim', 'dmarc'] as const).map((name) => (
              <div key={name} className="rounded-md bg-surface-raised px-2 py-1">
                <dt className="font-medium text-text-primary">{name.toUpperCase()}</dt>
                <dd>{names[domain[name]]}</dd>
              </div>
            ))}
          </dl>
          {domain.mx === 'missing' && (
            <p>Check inbound routing with your provider before relying on replies.</p>
          )}
          <p>
            Confirm authentication in your provider settings. These checks only show public records.
            {domain.dkim === 'unknown' && ' Check the DKIM selector with your provider.'}
          </p>
        </div>
      )}
      <dl className="space-y-2">
        <Check label="Last confirmed delivery" passed={!!state.delivery}>
          {state.delivery ? formatRelativeTime(state.delivery) : 'Unconfirmed'}
        </Check>
        <Check label="Reply inbox" passed={state.receiving}>
          {state.inbox}
        </Check>
        <Check label="Last incoming mail" passed={!!received}>
          {received ? formatRelativeTime(received) : 'Unconfirmed'}
        </Check>
        <Check label="Last matched reply" passed={!!state.reply}>
          {state.reply ? formatRelativeTime(state.reply) : 'Unconfirmed'}
        </Check>
      </dl>
      <p className="text-text-secondary">
        Delivery history covers tracked messages. Check your own inbox to confirm a sign-in test.
      </p>
    </section>
  )
}
