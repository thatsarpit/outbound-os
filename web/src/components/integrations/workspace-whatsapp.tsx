import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Radio, RefreshCw } from 'lucide-react'
import { api } from '@/api/client'
import { Button } from '@/components/ui'
import { workspaceApiPath } from '@/lib/workspace-path'
import { useAuthStore } from '@/stores/auth-store'

type Setup = { enabled: boolean; metaReady: boolean }

function useSetup() {
  const scope = useAuthStore((state) => state.dashboardScope)
  return useQuery({
    queryKey: ['workspace-whatsapp', scope],
    queryFn: () => api.get<Setup>('/whatsapp/setup'),
    retry: false,
  })
}

export function WorkspaceWhatsApp({ children }: { children: ReactNode }) {
  const setup = useSetup()
  const location = useLocation()
  const admin = useAuthStore((state) => state.user?.role === 'admin')
  if (setup.isPending) return <p role="status">Checking callback configuration…</p>
  if (!setup.data?.enabled || !admin)
    return (
      <section className="space-y-3 rounded-lg border border-border bg-surface p-5 text-sm">
        <h2 className="font-semibold">Connect WhatsApp</h2>
        <p>
          {setup.isError
            ? 'Callback settings could not be loaded.'
            : !admin
              ? 'A workspace administrator can connect this number.'
              : 'Ask your operator to enable WhatsApp callbacks and encryption for this workspace.'}{' '}
          Keep API tokens private.
        </p>
        <div className="flex flex-wrap gap-4">
          <a
            className="underline"
            href="mailto:hello@outboundos.space?subject=WhatsApp%20workspace%20connection"
          >
            Request connection
          </a>
          <a className="underline" href="https://outboundos.space/docs/whatsapp-cloud-api">
            Setup guide
          </a>
          <button type="button" className="underline" onClick={() => void setup.refetch()}>
            Check again
          </button>
        </div>
      </section>
    )
  const configure = location.pathname.endsWith('/configure')
  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-lg border border-border bg-surface p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Radio size={17} />
          Connect a WhatsApp number
        </h2>
        <ol className="grid gap-4 text-sm sm:grid-cols-3">
          <li>
            <Link className="font-medium underline" to="/integrations/whatsapp">
              1. Add an account
            </Link>
            <p className="mt-1 text-xs leading-5 text-text-secondary">
              Name the number. Keep it disabled during setup.
            </p>
          </li>
          <li>
            <Link className="font-medium underline" to="/integrations/whatsapp/configure">
              2. Connect your provider
            </Link>
            <p className="mt-1 text-xs leading-5 text-text-secondary">
              Select Meta or YCloud, save credentials and test the number.
            </p>
          </li>
          <li>
            <span className="font-medium">3. Verify replies</span>
            <p className="mt-1 text-xs leading-5 text-text-secondary">
              Register the callback. Send a message from your own phone and confirm it in{' '}
              <Link className="underline" to="/inbox">
                Inbox
              </Link>{' '}
              before enabling.
            </p>
          </li>
        </ol>
        {!setup.data.metaReady && (
          <p role="status" className="text-xs text-warning">
            Meta needs an app secret and verify token on this workspace. YCloud uses its own signing
            secret.
          </p>
        )}
        {!configure && (
          <Link
            className="inline-block text-xs font-medium underline"
            to="/integrations/whatsapp/configure"
          >
            Configure an existing number →
          </Link>
        )}
      </section>
      {children}
    </div>
  )
}

type Template = { name: string; language: string }

export function WhatsAppCallback({
  id,
  provider,
  configured,
}: {
  id: number
  provider: 'meta' | 'ycloud'
  configured: boolean
}) {
  const [copy, setCopy] = useState('')
  const path = workspaceApiPath(
    '/webhooks/whatsapp/' + (provider === 'meta' ? 'meta' : 'ycloud/' + id),
  )
  const templates = useQuery({
    queryKey: ['workspace-approved-templates', path, id],
    enabled: false,
    retry: false,
    queryFn: async () => {
      const data = await api.get<{ templates: Template[] }>(`/whatsapp/accounts/${id}/templates`)
      if (!Array.isArray(data?.templates))
        throw new Error('No provider response. Check the saved account.')
      return data.templates
    },
  })
  async function copyPath() {
    try {
      await navigator.clipboard.writeText(path)
      setCopy('Copied')
    } catch {
      setCopy('Select the path to copy it manually.')
    }
  }
  return (
    <section className="space-y-3 rounded-md border border-border bg-surface-raised p-4 text-xs leading-5">
      <h3 className="font-semibold">Callback for this workspace</h3>
      <p>Append this path to the public HTTPS address of your API gateway.</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="select-all break-all">{path}</code>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void copyPath()}
          leftIcon={copy === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
        >
          Copy path
        </Button>
      </div>
      {copy && <p role="status">{copy}</p>}
      <p>
        {provider === 'meta'
          ? 'In Meta, use this workspace’s verify token and subscribe to messages. The app secret stays on the server.'
          : 'In YCloud, subscribe to whatsapp.inbound_message.received and whatsapp.message.updated. Save this endpoint’s signing secret above.'}
      </p>
      {configured && (
        <div className="space-y-2 border-t border-border pt-3">
          <Button
            size="sm"
            variant="secondary"
            disabled={templates.isFetching}
            onClick={() => void templates.refetch()}
            leftIcon={<RefreshCw size={14} />}
          >
            {templates.isFetching ? 'Checking templates…' : 'Refresh approved templates'}
          </Button>
          {templates.error && <p role="alert">{templates.error.message}</p>}
          {templates.isSuccess &&
            (templates.data.length ? (
              <ul className="max-h-40 overflow-auto">
                {templates.data.map((t) => (
                  <li className="break-all" key={t.name + ':' + t.language}>
                    {t.name} · {t.language}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No approved templates returned. Check approval in your provider account.</p>
            ))}
        </div>
      )}
    </section>
  )
}
