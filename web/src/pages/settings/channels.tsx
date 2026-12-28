import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Mail, MessageSquare, Smartphone, Send, MessagesSquare } from 'lucide-react'
import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'
import { useWorkspaceChannels, type WorkspaceChannels } from '@/hooks/use-workspace-channels'
import { workspaceBase } from '@/lib/workspace-path'

const choices = [
  {
    id: 'email',
    name: 'Email',
    Icon: Mail,
    detail:
      'Choose a sender identity, test delivery and connect a reply inbox. Respect opt-outs on every send.',
    to: '/integrations/email',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    Icon: MessageSquare,
    detail: 'Use an approved business number and templates with customer permission.',
    to: '/integrations/whatsapp/configure',
  },
  {
    id: 'sms',
    name: 'SMS',
    Icon: Smartphone,
    detail: 'Save this preference for later. Text delivery is not available yet.',
    to: '',
  },
  {
    id: 'telegram',
    name: 'Telegram',
    Icon: Send,
    detail: 'Use your account for one-to-one conversations with permission.',
    to: '/integrations/telegram',
  },
  {
    id: 'imessage',
    name: 'iMessage',
    Icon: MessagesSquare,
    detail: 'Connect a Mac for conversations with your customers.',
    to: '/integrations/imessage',
  },
]

export function ChannelChoices({
  setup = false,
  onEdit,
}: {
  setup?: boolean
  onEdit?: (pending: boolean) => void
}) {
  const workspace = useWorkspaceChannels()
  const cache = useQueryClient()
  const admin = useAuthStore((s) => s.user?.role === 'admin' && s.dashboardScope !== 'demo')
  const [draft, setDraft] = useState<string[] | null>(null)
  const [editing, setEditing] = useState(false)
  const save = useMutation({
    mutationFn: async (enabled: string[]) => {
      const result = await api.put<WorkspaceChannels>('/workspace/channels', { enabled })
      if (!result?.configured) throw new Error('Save not confirmed')
      return result
    },
    onSuccess: async (result) => {
      cache.setQueryData(workspace.key, result)
      onEdit?.(false)
      setDraft(null)
      setEditing(false)
      await cache.invalidateQueries({
        predicate: (q) => /health|onboarding|channel|campaign/.test(String(q.queryKey[0])),
      })
    },
  })
  if (workspace.loading) return <p role="status">Loading channels…</p>
  if (workspace.isError)
    return (
      <Button variant="secondary" onClick={() => void workspace.refetch()}>
        Retry loading channels
      </Button>
    )
  const choosing = !workspace.configured || editing
  const current =
    draft ??
    (setup && !workspace.configured && !workspace.connected.length ? [] : workspace.enabled)
  const removed = workspace.connected.filter((id) => !current.includes(id))
  const options = choices.filter(
    (c) =>
      (!['imessage', 'telegram'].includes(c.id) ||
        (!workspaceBase && (!setup || workspace.isEnabled(c.id)))) &&
      (choosing || workspace.isEnabled(c.id)),
  )
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">
          {choosing ? 'Which channels will this workspace use?' : 'Your selected channels'}
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          {choosing
            ? 'Select channels in order of preference. The first connected channel is the default for new campaigns.'
            : 'Connect a sender to start outreach. Check delivery and replies before contacting customers.'}
        </p>
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
        {options.map(({ id, name, Icon, detail, to }) => {
          const checked = current.includes(id)
          const connected = workspace.isConnected(id)
          return (
            <li key={id} className="flex flex-wrap items-center gap-3 p-4">
              <label className="flex min-w-0 flex-1 basis-64 items-start gap-3">
                {choosing && (
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-current"
                    disabled={!admin || save.isPending}
                    checked={checked}
                    onChange={() => {
                      onEdit?.(true)
                      save.reset()
                      setDraft(checked ? current.filter((item) => item !== id) : [...current, id])
                    }}
                  />
                )}
                <Icon className="mt-0.5 size-5 shrink-0 text-text-secondary" aria-hidden />
                <span className="grid gap-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {name}
                    <span className="text-xs text-text-muted">
                      {!checked
                        ? 'Not used'
                        : !to
                          ? 'Planned'
                          : connected
                            ? 'Connected'
                            : 'Not connected'}
                    </span>
                  </span>
                  <span className="text-xs leading-5 text-text-secondary">{detail}</span>
                </span>
              </label>
              {to &&
                checked &&
                workspace.isEnabled(id) &&
                !draft &&
                (!setup || workspace.configured) && (
                  <Button asChild size="sm" variant="secondary">
                    <Link to={to + (setup ? '?setup=channels' : '')}>
                      {connected ? 'Manage' : 'Connect'} {name}
                    </Link>
                  </Button>
                )}
            </li>
          )
        })}
      </ul>
      {removed.length > 0 && (
        <p role="alert" className="text-sm text-warning">
          Turning off a connected channel will block outgoing messages. Pause active campaigns and
          sequences before saving. Account details and history stay in place.
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not confirm the change. Refresh and check the selected channels.
        </p>
      )}
      {admin && (
        <div className="flex flex-wrap items-center gap-3">
          {choosing ? (
            <Button
              disabled={!current.length || (!draft && workspace.configured) || save.isPending}
              onClick={() => save.mutate(current)}
            >
              {save.isPending ? 'Saving…' : 'Save channels'}
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Change channels
            </Button>
          )}
          {(draft || editing) && (
            <Button
              variant="ghost"
              onClick={() => {
                onEdit?.(false)
                setDraft(null)
                setEditing(false)
                save.reset()
              }}
            >
              Cancel
            </Button>
          )}
          {save.isSuccess && (
            <p role="status" className="text-xs text-text-secondary">
              Channel choices saved.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export default function ChannelsPage() {
  return (
    <section className="max-w-3xl space-y-5">
      <ChannelChoices />
      <aside className="rounded-xl border border-border bg-surface p-4 text-sm text-text-secondary">
        <h2 className="mb-1 font-semibold text-text-primary">Sending hours and consent</h2>
        Set your time zone in{' '}
        <Link className="underline" to="/settings/workspace">
          Workspace settings
        </Link>{' '}
        and choose a sending schedule in{' '}
        <Link className="underline" to="/campaigns">
          Campaigns
        </Link>
        . Enabling a channel does not grant consent or remove suppression.
      </aside>
    </section>
  )
}
