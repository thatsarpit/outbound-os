import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api/client'
import { useAuthStore } from '@/stores/auth-store'
import { Button } from '@/components/ui'
import { toast } from '@/stores/toast-store'

interface Job {
  id: string
  status: string
  total: number
  checked: number
  counts: Record<string, number>
  createdAt: string
  error: string | null
}
interface Results extends Job {
  page: number
  pages: number
  results: {
    email: string; status: string; reason?: string; reasonText?: string; score?: number
    provider?: string; suggestion?: string; mx?: string[]; freeProvider?: boolean; checkedAt?: string
    spfPresent?: boolean | null; dmarcPresent?: boolean | null; breakdown?: {label: string; points: number}[]
  }[]
}

interface Settings {
  enabled: boolean
  required: boolean
  autoImport: boolean
  unknownPolicy: 'hold' | 'send'
  catchAllDomains?: string[]
}

function Protection({ current }: { current: Settings }) {
  const client = useQueryClient()
  const [enabled, setEnabled] = useState(current.enabled)
  const [autoImport, setAuto] = useState(current.autoImport)
  const [allow, setAllow] = useState(current.unknownPolicy === 'send')
  const [domains, setDomains] = useState(current.catchAllDomains?.join(', ') || '')
  const save = useMutation({
    mutationFn: () => api.put('/email/verification/settings', {
      enabled, autoImport, unknownPolicy: allow ? 'send' : 'hold',
      catchAllDomains: domains.trim().toLowerCase().split(/[,\s]+/).filter(Boolean),
    }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['email-verification-jobs'] })
      toast.success('Email verification settings saved.')
    },
    onError: (error: Error) => toast.error(error.message),
  })
  return (
    <details className="rounded-lg border border-border px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium">Send protection {current.enabled ? 'on' : 'off'} · Check imports {current.autoImport ? 'on' : 'off'}</summary>
      <div className="mt-3 grid gap-3 leading-5">
        <label><input type="checkbox" checked={enabled} disabled={current.required} onChange={e => { setEnabled(e.target.checked); if (!e.target.checked) setAllow(false) }} /> Protect sales email and cancel queued email to invalid or disposable addresses</label>
        <label><input type="checkbox" checked={autoImport} onChange={e => setAuto(e.target.checked)} /> Check new contacts after CSV or API imports</label>
        <label><input type="checkbox" checked={allow} disabled={current.required || !enabled} onChange={e => setAllow(e.target.checked)} /> Allow unconfirmed personal mailboxes on working domains</label>
        <p className="text-text-secondary">Leave this off to hold all unknown addresses. Consent and suppression rules always apply. Catch-all, shared and risky addresses stay on hold with protection enabled.</p>
        {current.required && <p>Strict protection is required by your installation.</p>}
        <label>Known catch-all domains
          <input value={domains} onChange={e => setDomains(e.target.value)} placeholder="example.test, company.test" className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5" />
        </label>
        <p className="text-text-secondary">Only add exact domains you have confirmed accept mail for any recipient.</p>
        <div><Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>Save settings</Button></div>
      </div>
    </details>
  )
}

function Counts({ job }: { job: Job }) {
  const unknown = job.counts.unknown || 0
  const percentage = job.checked ? Math.round(100 * unknown / job.checked) : 0
  return <span className="flex flex-wrap gap-x-3 gap-y-1 text-text-secondary">
    <span className="font-medium text-text-primary">{unknown} unknown ({percentage}%)</span>
    {Object.entries(job.counts).filter(([key, n]) => key !== 'unknown' && n > 0).map(([label, value]) =>
      <span key={label}>{value} {label.replace(/_/g, ' ')}</span>)}
  </span>
}

export function EmailVerificationPanel() {
  const { user, dashboardScope } = useAuthStore()
  const client = useQueryClient()
  const [emails, setEmails] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const allowed = user?.role === 'admin'
  const batches = useQuery({
    queryKey: ['email-verification-jobs', dashboardScope],
    queryFn: async () => {
      const result = await api.get<Settings & { jobs: Job[] }>('/email/verification/jobs')
      if (!Array.isArray(result?.jobs) || typeof result?.enabled !== 'boolean') throw new Error('The verification response was incomplete.')
      return result
    },
    enabled: allowed,
    refetchInterval: 5000,
    meta: { silent: true },
  })
  const results = useQuery({
    queryKey: ['email-verification-results', dashboardScope, selected, page],
    queryFn: async () => {
      const result = await api.get<Results>(`/email/verification/jobs/${selected}?page=${page}`)
      if (!result) throw new Error('The verification response was empty.')
      return result
    },
    enabled: allowed && Boolean(selected),
    refetchInterval: 5000,
    meta: { silent: true },
  })
  const create = useMutation({
    mutationFn: async (allLeads: boolean) => {
      const result = await api.post<Job>('/email/verification/jobs', allLeads ? { allLeads: true } : { emails: emails.split(/[\n,;]+/).map(item => item.trim()).filter(Boolean) })
      if (!result) throw new Error('The verification batch could not be confirmed.')
      return result
    },
    onSuccess: job => {
      setSelected(job.id); setPage(1)
      void client.invalidateQueries({ queryKey: ['email-verification-jobs'] })
      toast.success('Email verification started. No email will be sent.')
    },
    onError: (error: Error) => toast.error(error.message),
  })
  if (!allowed) return null
  return (
    <section aria-labelledby="email-verification-title" className="space-y-4 rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div>
        <h2 id="email-verification-title" className="text-sm font-semibold">Email verification</h2>
        <p className="mt-1 max-w-3xl text-xs leading-5 text-text-secondary">
          Check lead addresses without sending email. Ready requires a working domain and confirmed
          delivery to that address in the past 30 days. A score describes evidence, not a delivery probability.
        </p>
      </div>
      {batches.data && <Protection current={batches.data} key={dashboardScope} />}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => create.mutate(true)} disabled={create.isPending}>Verify lead email list</Button>
      </div>
      <label className="block space-y-2 text-xs text-text-secondary">
        <span>Or paste addresses from existing leads, separated by lines or commas</span>
        <textarea value={emails} onChange={event => setEmails(event.target.value)} rows={3}
          className="w-full rounded-md border border-border bg-background p-3 text-sm" />
      </label>
      <Button variant="secondary" disabled={create.isPending || !emails.trim()} onClick={() => create.mutate(false)}>Verify pasted addresses</Button>
      {batches.isError && <p role="status" className="text-sm text-warning">Could not load verification. Check the API connection.</p>}
      <div className="space-y-2">
        {batches.data?.jobs.map(job => <button key={job.id} onClick={() => { setSelected(job.id); setPage(1) }}
          className="flex w-full flex-wrap justify-between gap-2 rounded-md border border-border p-3 text-left text-xs">
          <span>{job.status} · {job.checked}/{job.total} checked</span>
          <Counts job={job} />
          {job.error && <span className="w-full text-warning">{job.error}</span>}
        </button>)}
      </div>
      {selected && results.isError && <p role="status" className="text-sm text-warning">Could not load the selected batch.</p>}
      {results.data && <div className="space-y-3">
        <p className="text-xs text-text-secondary">Results at the time of this check. Expand an address to see the evidence.</p>
        <div className="divide-y divide-border rounded-lg border border-border px-3 text-xs">
          {results.data.results.map(row => <details key={row.email} className="py-3">
            <summary className="cursor-pointer">
              <span className="break-all font-medium">{row.email}</span>
              <span className="ml-2 inline-block capitalize">{row.reason === 'mail_domain_ready' ? 'Legacy domain check' : row.status.replace(/_/g, ' ')}</span>
              {row.score != null && <span className="ml-2 inline-block tabular-nums text-text-secondary">{row.score}/100</span>}
            </summary>
            <div className="mt-2 space-y-1 break-words leading-5 text-text-secondary">
              <p>{row.reasonText || row.reason?.replace(/_/g, ' ')}</p>
              {row.suggestion && <p>Possible correction — {row.suggestion}</p>}
              {row.provider && <p>{row.provider}{row.freeProvider && ' · Free email service'}</p>}
              {!!row.mx?.length && <p>Mail servers · {row.mx.join(', ')}</p>}
              {row.spfPresent != null && <p>SPF {row.spfPresent ? 'found' : 'absent'}</p>}
              {row.dmarcPresent != null && <p>DMARC {row.dmarcPresent ? 'found' : 'absent'}</p>}
              {row.breakdown?.map(item => <p key={item.label}>{item.label} · {item.points > 0 ? '+' : ''}{item.points}</p>)}
              {row.checkedAt && <p>Checked {new Date(row.checkedAt).toLocaleString()}</p>}
            </div>
          </details>)}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous results</Button>
          <span className="text-xs">{page}/{results.data.pages}</span>
          <Button variant="secondary" disabled={page >= results.data.pages} onClick={() => setPage(value => value + 1)}>Next results</Button>
        </div>
      </div>}
    </section>
  )
}
