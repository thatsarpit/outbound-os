import { isIndiaWorkspace } from '@/lib/lead-source-options'
import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { SenderCenter } from '@/components/integrations/sender-center'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { LucideIcon } from 'lucide-react'
import {
  Bot,
  ArrowUpRight,
  FileSpreadsheet,
  Globe,
  Megaphone,
  Mail,
  MessageCircle,
  MessageSquare,
  Send,
  Sheet,
  Store,
  Webhook,
  Workflow,
} from 'lucide-react'
import { onboardingStatusQuery, type OnboardingStatus } from '@/api/endpoints/onboarding'
import { inboxApi } from '@/api/endpoints/inbox'
import type { InboxChannelHealth, ConversationChannel } from '@/api/types'
import { CHANNELS, CONVERSATION_CHANNELS, formatChannelHealthDetail } from '@/lib/channels'
import { useAuthStore } from '@/stores/auth-store'
import { channelSummary } from '@/lib/channel-summary'
import { cn } from '@/lib/utils'

type Integration = {
  name: string
  detail: string
  indiaDetail?: string
  icon: LucideIcon
  to: string
  /** Reads connected-ness from the onboarding status; omitted = no status shown. */
  connected?: (status: OnboardingStatus) => boolean
  channel?: ConversationChannel
  action?: string
}

type Group = { title: string; blurb: string; items: Integration[] }

/**
 * Everything Outbound OS connects to, on one page, grouped by what it does.
 * Each card goes to the page that sets it up; the connected badge comes from
 * the same status endpoint the setup wizard uses.
 */
const GROUPS: Group[] = [
  {
    title: 'Reach out',
    blurb: 'Messaging accounts and reply connections for your shared inbox.',
    items: [
      {
        name: 'WhatsApp',
        detail: "Meta's official Cloud API. Approved templates for first contact.",
        icon: MessageSquare,
        to: '/integrations/whatsapp',
        channel: 'whatsapp',
        connected: (s) => s.channels.whatsapp,
      },
      {
        name: 'Email',
        detail: 'Connect your email sender and inbox for outreach and replies.',
        icon: Mail,
        to: '/integrations/email',
        channel: 'email',
        connected: (s) => s.channels.email,
      },
      {
        name: 'Telegram',
        detail: 'Your own Telegram account for one-to-one conversations.',
        icon: Send,
        to: '/integrations/telegram',
        channel: 'telegram',
        connected: (s) => s.channels.telegram,
      },
      {
        name: 'iMessage',
        detail: 'Through a Mac running BlueBubbles.',
        icon: MessageCircle,
        to: '/integrations/imessage',
        channel: 'imessage',
        connected: (s) => s.channels.imessage,
      },
    ],
  },
  {
    title: 'Bring leads in',
    blurb: 'Capture leads from forms, imports and external tools.',
    items: [
      {
        name: 'CSV import',
        detail: 'Upload a CSV from Google Sheets or another CRM and review the rows.',
        icon: FileSpreadsheet,
        to: '/import',
        action: 'Import leads',
      },
      {
        name: CHANNELS.webchat.label,
        detail: 'Embedded chat and hosted links for customer support or sales.',
        icon: CHANNELS.webchat.icon,
        to: '/integrations/website-chat',
        channel: 'webchat',
      },
      {
        name: 'Incoming webhooks',
        detail: 'Receive leads from website forms, Typeform, Tally or a custom app.',
        icon: Globe,
        to: '/integrations/webhooks',
        connected: (s) => s.counts.leadSources > 0,
      },
      {
        name: 'Zapier, Make, n8n',
        detail: 'Connect any app those tools support with one webhook step.',
        icon: Workflow,
        to: '/integrations/webhooks',
      },
      {
        name: 'Facebook Lead Ads',
        detail: 'Instant-form leads from Meta ads.',
        icon: Megaphone,
        to: '/integrations/webhooks',
      },
      {
        name: 'Marketplaces',
        detail: 'Explore marketplace connections or configure a custom webhook.',
        indiaDetail: 'Connect TradeIndia or JustDial with a preset for incoming leads.',
        icon: Store,
        to: '/integrations/webhooks',
      },
    ],
  },
  {
    title: 'Send data out',
    blurb: 'Keep other tools in step with what happens here.',
    items: [
      {
        name: 'Google Sheets',
        detail: 'A live row for every new lead and reply.',
        icon: Sheet,
        to: '/integrations/sheets',
        connected: (s) => s.integrations.googleSheets,
      },
      {
        name: 'Outgoing webhooks',
        detail: 'Signed events for leads and messages, to any URL.',
        icon: Webhook,
        to: '/integrations/webhooks',
        connected: (s) => s.integrations.outgoingWebhooks,
      },
    ],
  },
  {
    title: 'Work with AI',
    blurb: 'Bring this workspace into the AI agent you already use.',
    items: [
      {
        name: 'AI agents & MCP',
        detail:
          'Connect ChatGPT, Codex, Claude or another agent. Copy the server URL and follow guided setup.',
        icon: Bot,
        to: '/integrations/mcp',
        action: 'Connect an AI agent',
      },
    ],
  },
]

export default function IntegrationCatalogue({ healthOnly = false }: { healthOnly?: boolean }) {
  const { data: status } = useQuery({ ...onboardingStatusQuery, enabled: !healthOnly })
  const scope = useAuthStore((state) => state.dashboardScope)
  const check = useQuery({
    queryKey: ['inbox-channel-health', scope],
    queryFn: inboxApi.channelHealth,
    refetchInterval: 60_000,
    retry: false,
    meta: { silent: true },
  })
  const health = check.isError || !check.data ? undefined : check.data
  const healthError = check.isError
  const { isEnabled } = useWorkspaceChannels()
  const visible = CONVERSATION_CHANNELS.filter((id) =>
    id === 'webchat' ? health?.webchat?.status === 'ready' : isEnabled(id),
  )
  const groups = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.channel || visible.includes(item.channel)),
  })).filter((group) => group.items.length)
  const summary =
    health &&
    channelSummary(
      health,
      visible.filter((id) => health[id]?.total),
    )
  const label = summary
    ? !summary.rows.length
      ? 'Connect a channel to get started'
      : `${summary.ready} of ${summary.rows.length} ${summary.rows.length === 1 ? 'channel' : 'channels'} connected`
    : healthError
      ? 'Channel status unavailable'
      : 'Checking channel health…'

  if (healthOnly) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="status">
            <h2 className="text-sm font-semibold">{label}</h2>
            {health && (
              <p className="text-xs text-text-secondary">
                Checked at {new Date(check.dataUpdatedAt).toLocaleTimeString()} · Refreshes every
                minute
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={check.isFetching}
            onClick={() => void check.refetch()}
            className="min-h-11 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"
          >
            {check.isFetching ? 'Checking…' : 'Check again'}
          </button>
        </div>
        <SenderCenter />
        {summary && (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {summary.rows.map(({ id, item, state }) => {
              const channel = CHANNELS[id]
              const Icon = channel.icon
              const to = id === 'webchat' ? 'website-chat' : id
              const action = state === 'unused' ? 'Set up' : state === 'ready' ? 'Manage' : 'Review'
              return (
                <li key={id}>
                  <Link
                    to={`/integrations/${to}`}
                    className="flex items-start gap-3 p-4 hover:bg-surface-raised"
                  >
                    <Icon aria-hidden className={cn('mt-1 size-5 shrink-0', channel.text)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{channel.label}</span>
                        <span
                          className={cn(
                            'rounded-full px-2 py-1 text-xs',
                            {
                              ready: 'bg-success-muted text-success',
                              limited: 'bg-warning-muted text-warning',
                              offline: 'bg-danger-muted text-danger',
                              unused: 'bg-surface-raised text-text-secondary',
                            }[state],
                          )}
                        >
                          {
                            {
                              ready: 'Connected',
                              limited: 'Limited',
                              offline: 'Offline',
                              unused: 'Not configured',
                            }[state]
                          }
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-text-secondary">
                        {formatChannelHealthDetail(item.detail)}
                      </p>
                    </div>
                    <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium">
                      {action} <ArrowUpRight aria-hidden className="size-3" />
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        {isEnabled('whatsapp') && health?.inbound && (
          <p className="text-sm text-text-secondary">
            <strong>Inbound webhook</strong> · {health.inbound.detail}
          </p>
        )}
        <p className="text-xs text-text-secondary">
          Connections reflect account settings. Confirm delivery and replies with a test contact
          before launching a campaign.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-surface px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">Your connected workspace</h2>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            Manage channel accounts, inbox connections, and data sources in one place.
          </p>
        </div>
        <Link
          to="/integrations/health"
          className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-2 text-xs text-text-secondary hover:bg-surface-raised"
        >
          {label} · View health <ArrowUpRight aria-hidden className="size-3" />
        </Link>
      </div>
      {groups.map((group) => (
        <section key={group.title} aria-labelledby={`group-${group.title}`}>
          <h2
            id={`group-${group.title}`}
            className="text-sm font-semibold tracking-tight text-text-primary"
          >
            {group.title}
          </h2>
          <p className="mt-0.5 text-[12px] text-text-secondary">{group.blurb}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {group.items.map((item) => (
              <IntegrationCard
                key={item.name}
                item={item}
                status={status || undefined}
                health={health || undefined}
                healthError={healthError}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function IntegrationCard({
  item,
  status,
  health,
  healthError,
}: {
  item: Integration
  status?: OnboardingStatus
  health?: InboxChannelHealth
  healthError: boolean
}) {
  const Icon = item.icon
  const detail = isIndiaWorkspace(status?.profile?.BUSINESS_COUNTRY)
    ? item.indiaDetail ?? item.detail
    : item.detail
  const channel = item.channel && health?.[item.channel]
  const configured = status && item.connected ? item.connected(status) : false
  const label = item.channel
    ? channel
      ? !channel.total && channel.status !== 'ready'
        ? 'Not connected'
        : { ready: 'Connected', limited: 'Limited', offline: 'Offline' }[channel.status]
      : healthError
        ? 'Unavailable'
        : 'Checking…'
    : item.connected
      ? status
        ? configured
          ? 'Configured'
          : 'Not configured'
        : 'Checking…'
      : null
  const tone =
    channel?.status === 'ready'
      ? 'bg-success-muted text-success'
      : channel?.status === 'offline' && channel.total > 0
        ? 'bg-danger-muted text-danger'
        : channel?.status === 'limited'
          ? 'bg-warning-muted text-warning'
          : 'bg-surface-raised text-text-muted'
  const external = item.to.startsWith('http')
  const className =
    'group flex h-full min-w-0 flex-col rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent'
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background">
          <Icon
            aria-hidden="true"
            className={cn(
              'h-4 w-4',
              item.channel ? CHANNELS[item.channel].text : 'text-text-secondary',
            )}
          />
        </span>
        {label && (
          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-medium', tone)}>
            {label}
          </span>
        )}
      </span>
      <span className="mt-3 text-sm font-semibold text-text-primary">{item.name}</span>
      <span className="mt-1 flex-1 text-xs leading-5 text-text-secondary">{detail}</span>
      {channel && channel.total > 0 && channel.status !== 'ready' && (
        <span className="mt-2 text-[11px] leading-4 text-text-muted">
          {formatChannelHealthDetail(channel.detail)}
        </span>
      )}
      <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-text-primary">
        {item.action || (external ? 'View documentation' : 'Manage connection')}{' '}
        <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
      </span>
    </>
  )
  return external ? (
    <a href={item.to} target="_blank" rel="noreferrer" className={className}>
      {body}
    </a>
  ) : (
    <Link to={item.to} className={className}>
      {body}
    </Link>
  )
}
