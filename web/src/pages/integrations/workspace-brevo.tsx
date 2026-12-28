import { useState } from 'react'
import { api } from '@/api/client'
import { Button } from '@/components/ui'
import { MailCheck } from 'lucide-react'

type Result = 'found' | 'missing' | 'unknown'
type Sender = {
  email: string
  mx: Result
  spf?: Result
  dkim?: Result | 'partial'
  dmarc?: Result
  dailyLimit: number
  selected: boolean
}

const resultNames = { found: 'Found', missing: 'Missing', partial: '1 of 2', unknown: 'Unchecked' }

function DomainRecords({ sender, domain }: { sender: Sender; domain: string }) {
  return (
    <section className="rounded-md border border-border p-3 text-xs leading-5">
      <h3 className="break-all font-semibold">{domain}</h3>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(['mx', 'spf', 'dkim', 'dmarc'] as const).map((record) => {
          const status = sender[record] ?? 'unknown'
          return (
            <div key={record} className="rounded bg-surface-raised px-2 py-1">
              <dt className="text-text-secondary">{record.toUpperCase()}</dt>
              <dd
                className={
                  status === 'found' ? 'font-medium text-success' : 'font-medium text-text-primary'
                }
              >
                {resultNames[status]}
              </dd>
            </div>
          )
        })}
      </dl>
      {sender.mx !== 'found' && (
        <p className="mt-2 text-danger">
          {sender.mx === 'missing' ? 'No MX record found.' : 'Could not check MX records.'} Replies
          may bounce. Add a mailbox or Cloudflare Email Routing before sending.
        </p>
      )}
      {(sender.dkim !== 'found' || sender.dmarc !== 'found') && (
        <p className="mt-2">
          Compare both DKIM aliases and the DMARC record with Brevo’s domain settings.
        </p>
      )}
    </section>
  )
}

export function WorkspaceBrevo({
  refresh,
  callback,
}: {
  refresh: () => void
  callback?: { path: string; lastEvent: string | null }
}) {
  const [copyStatus, setCopyStatus] = useState('')
  async function copyPath() {
    try {
      await navigator.clipboard.writeText(callback!.path)
      setCopyStatus('Copied')
    } catch {
      setCopyStatus('Select the path to copy it manually.')
    }
  }
  const [key, setKey] = useState('')
  const [rows, setRows] = useState<Sender[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const chosen = rows.filter((row) => row.selected)
  const domains = new Map(rows.map((row) => [row.email.slice(row.email.lastIndexOf('@') + 1), row]))
  async function connect() {
    setBusy(true)
    setMessage('')
    try {
      if (rows.length) {
        const selection = chosen.map(({ email, dailyLimit }) => ({ email, dailyLimit }))
        await api.post('/email/setup/brevo', { key, selection })
        setKey('')
        setRows([])
        setMessage('Senders connected. Send a test to your sign-in address below.')
        refresh()
      } else {
        const result = await api.post<{ senders: Sender[] }>('/email/setup/brevo', { key })
        if (!result?.senders.length)
          setMessage(
            'No new verified senders. Verify an address in Brevo or check existing accounts below.',
          )
        setRows((result?.senders ?? []).map((row) => ({ ...row, selected: true, dailyLimit: 25 })))
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Check your Brevo access and try again.')
    } finally {
      setBusy(false)
    }
  }
  function change(email: string, patch: Partial<Sender>) {
    setRows(rows.map((row) => (row.email === email ? { ...row, ...patch } : row)))
  }
  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-5 text-sm">
      <details className="space-y-3">
        <summary className="cursor-pointer font-semibold">
          <MailCheck size={18} className="mx-2 inline" aria-hidden />
          Connect senders with an API key
        </summary>
        <p className="text-text-secondary">
          Use a separate Brevo account for this workspace. Only email people who opted in. Brevo may
          require account approval before sending.
        </p>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void connect()
          }}
        >
          <label className="block font-medium">
            Brevo API key
            <input
              type="password"
              autoComplete="off"
              required
              disabled={busy}
              value={key}
              className="mt-1 block w-full rounded-md border border-border bg-transparent px-3 py-2"
              onChange={(e) => {
                setKey(e.target.value)
                setRows([])
                setMessage('')
              }}
            />
          </label>
          {rows.length > 0 && (
            <>
              <div className="grid gap-3 xl:grid-cols-2">
                {Array.from(domains, ([domain, sender]) => (
                  <DomainRecords key={domain} domain={domain} sender={sender} />
                ))}
              </div>
              <p className="text-xs leading-5 text-text-secondary">
                These checks show public DNS records only. Confirm authentication in Brevo. Add SPF
                only if your provider requests it.
              </p>
            </>
          )}
          {rows.length > 0 && (
            <p className="text-xs text-text-secondary">
              Choose senders and daily limits. Your provider’s shared account limit still applies.
            </p>
          )}
          {rows.map((row) => (
            <div
              key={row.email}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"
            >
              <label className="flex min-w-0 items-center gap-2">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={row.selected}
                  onChange={(e) => change(row.email, { selected: e.target.checked })}
                />
                <span className="break-all">{row.email}</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input
                  aria-label={row.email + ' daily limit'}
                  type="number"
                  required
                  min={1}
                  max={300}
                  disabled={busy || !row.selected}
                  value={row.dailyLimit || ''}
                  className="w-20 rounded-md border border-border bg-transparent p-2"
                  onChange={(e) => change(row.email, { dailyLimit: Number(e.target.value) })}
                />
                per day
              </label>
            </div>
          ))}
          <Button type="submit" disabled={busy || (!!rows.length && !chosen.length)}>
            {busy
              ? 'Checking…'
              : rows.length
                ? 'Connect selected senders'
                : 'Find verified senders'}
          </Button>
          {rows.length > 0 && (
            <button
              type="button"
              disabled={busy}
              className="ml-3 underline"
              onClick={() => {
                setRows([])
                setKey('')
              }}
            >
              Cancel
            </button>
          )}
        </form>
        {message && <p role="status">{message}</p>}
      </details>
      <div className="space-y-2 rounded-md border border-border bg-surface-raised p-3 text-xs leading-5">
        <h3 className="font-semibold">Delivery events</h3>
        {callback ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <code className="break-all select-all">{callback.path}</code>
              <button type="button" className="underline" onClick={() => void copyPath()}>
                Copy path
              </button>
            </div>
            {copyStatus && <p role="status">{copyStatus}</p>}
            <p>
              {callback.lastEvent
                ? 'Last event received ' + new Date(callback.lastEvent).toLocaleString()
                : 'No events yet. Send a test event from the delivery settings in your email account.'}
            </p>
          </>
        ) : (
          <p>Sending only. Contact support to connect delivery events for this workspace.</p>
        )}
        <p className="text-text-secondary">
          Check opt-outs manually until event delivery is verified. Connect a reply inbox
          separately, even when MX records exist.
        </p>
      </div>
    </section>
  )
}

export function TestToSelf({ id }: { id: number }) {
  const [state, setState] = useState('')
  async function send() {
    setState('Sending…')
    try {
      await api.post('/email/setup/test', { id })
      setState('Provider accepted the test. Check your inbox.')
    } catch (error) {
      setState(error instanceof Error ? error.message : 'Unable to confirm the test.')
    }
  }
  return (
    <div className="mb-3 space-y-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={state === 'Sending…'}
        onClick={() => void send()}
      >
        Send test to my sign-in email
      </Button>
      {state && (
        <p className="text-xs" role="status">
          {state}
        </p>
      )}
    </div>
  )
}
