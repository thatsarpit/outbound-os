import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { systemApi } from '@/api/endpoints/system'
import { groupChannelHistory } from '@/lib/outreach-channels'
import { DashboardLayout } from '@/components/ui/dashboard-layout'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  BarChart,
  Bar,
  ReferenceLine,
} from 'recharts'
import {
  Users,
  Send,
  MessageSquare,
  TrendingUp,
  ChevronRight,
  PhoneOff,
  Clock,
  Inbox,
  Activity,
  ArrowRight,
} from 'lucide-react'
import { overviewApi } from '@/api/endpoints/overview'
import { useChartTheme } from '@/hooks/use-chart-theme'
import { useChartFormatters } from '@/hooks/use-chart-formatters'
import { cn, formatCount } from '@/lib/utils'
import { formatDate } from '@/lib/format-date'
import { CHANNELS as CHANNEL_META, CHANNEL_ORDER } from '@/lib/channels'
import { MetricCard } from '@/components/ui/metric-card'
import { StageDistribution } from '@/components/ui/stage-distribution'
import { SectionCard } from '@/components/ui/section-card'
import { WidgetCard } from '@/components/ui/widget-card'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { WorkQueues } from '@/components/overview/work-queues'
import { useAuthStore } from '@/stores/auth-store'
import { PageHeader } from '@/components/ui/page-header'
import { SetupChecklist } from '@/components/onboarding/setup-checklist'
import { ErrorState } from '@/components/ui/error-state'
import { LoadingState } from '@/components/ui/loading-state'

const CHANNEL_KEYS = [...CHANNEL_ORDER, 'other'] as const
const STAGES = ['new', 'contacted', 'replied', 'engaged', 'closed']
function labelFor(status: string) {
  return status
    .replace(/^wa_/, 'WhatsApp ')
    .replace(/_/g, ' ')
    .replace(/^./, (s) => s.toUpperCase())
}
function change(current: number, previous: number) {
  return previous === 0 ? undefined : ((current - previous) / previous) * 100
}

function AttentionRow({
  icon: Icon,
  label,
  count,
  tone,
  to,
}: {
  icon: React.ElementType
  label: string
  count: number
  tone: 'warning' | 'info'
  to: string
}) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-focus"
    >
      <Icon
        aria-hidden="true"
        className={cn('h-4 w-4 shrink-0', tone === 'warning' ? 'text-warning' : 'text-info')}
      />
      <span className="min-w-0 flex-1 text-[13px] text-text-secondary">{label}</span>
      <span className="text-sm font-semibold tabular-nums">{formatCount(count)}</span>
      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-text-muted" />
    </Link>
  )
}

export default function OverviewPage() {
  const { enabled, isEnabled } = useWorkspaceChannels()
  const canViewHealth = useAuthStore(s => s.isManagerOrAbove())
  const canCampaign = useAuthStore((s) => s.hasCapability('page.campaigns'))
  const canConnect = useAuthStore((s) => s.hasCapability('page.integrations'))
  const canImport = useAuthStore((s) => s.hasCapability('page.import'))
  const scope = useAuthStore((s) => s.dashboardScope)
  const [days, setDays] = useState<7 | 14 | 30>(14)
  const theme = useChartTheme()
  const chartNumbers = useChartFormatters()
  const statsQuery = useQuery({
    queryKey: ['overview-stats', days, scope],
    queryFn: () => overviewApi.getStats(days),
    refetchInterval: 30_000,
  })
  const chartsQuery = useQuery({
    queryKey: ['overview-charts', days, scope],
    queryFn: () => overviewApi.getCharts(days),
    refetchInterval: 30_000,
  })
  const healthQuery = useQuery({
    queryKey: ['system-health', scope],
    enabled: canViewHealth,
    queryFn: () => systemApi.getHealth(),
    staleTime: 30_000,
    meta: { silent: true },
  })
  const health = healthQuery.data?.health
  const activeChannels = CHANNEL_ORDER.filter(id => isEnabled(id) &&
    ['connected', 'error'].includes(health?.channels?.[id] ?? ''))
  const emailQuery = useQuery({
    enabled: isEnabled('email'),
    queryKey: ['email-performance', days, scope],
    queryFn: () => overviewApi.getEmailPerformance(`${days}d`),
    refetchInterval: 120_000,
  })
  const stats = statsQuery.data
  const rawCharts = chartsQuery.data
  const charts = rawCharts && {
    ...rawCharts,
    msgsByDay: rawCharts.msgsByDay.map(day => groupChannelHistory(day, enabled)),
  }
  const email = emailQuery.data
  const visibleChannels = CHANNEL_KEYS.filter((channel) =>
    (charts?.msgsByDay ?? []).some((day) => day[channel] > 0),
  )
  const seriesOrder = [...visibleChannels, 'count', 'previousTotal']
  const current = stats?.period?.current
  const previous = stats?.period?.previous
  const messageRows = (charts?.msgsByDay ?? []).map((day) => ({
    day: day.day,
    ...Object.fromEntries(visibleChannels.map(id => [id === 'other' ? 'Other' : CHANNEL_META[id].label, day[id]])),
    total: day.count,
    previousTotal: day.previousTotal,
  }))
  const stageRows = [...(charts?.statusDist ?? [])]
    .map(stage => !isEnabled('whatsapp') && stage.status.startsWith('wa_')
      ? { ...stage, status: 'contact_unavailable' } : stage)
    .sort(
    (a, b) => STAGES.indexOf(a.status) - STAGES.indexOf(b.status),
  )
  const stageColors = theme.ordinalStages
  const stages = stageRows.map((stage) => ({
    label: labelFor(stage.status),
    value: stage._count.id,
    href: stage.status === 'contact_unavailable' ? '/leads' : `/leads?status=${encodeURIComponent(stage.status)}`,
    color: STAGES.includes(stage.status) ? stageColors[STAGES.indexOf(stage.status)] : theme.axis,
    offProgression: !STAGES.includes(stage.status),
  }))
  const emailRows = (email?.variants ?? []).slice(0, 5).map((variant) => ({
    variant: variant.variant,
    rate: variant.sent ? Math.round((variant.replied / variant.sent) * 1000) / 10 : 0,
    replied: variant.replied,
    sent: variant.sent,
  }))
  const emailChartHeight = Math.max(140, emailRows.length * 38 + 60)
  const average = email?.totals.sent ? (email.totals.replied / email.totals.sent) * 100 : 0
  const emailScale = Math.min(
    100,
    Math.max(
      10,
      Math.ceil((Math.max(average, ...emailRows.map((row) => row.rate)) * 1.25) / 10) * 10,
    ),
  )
  const tickStep = emailScale <= 20 ? 10 : 20
  const emailTicks = Array.from(
    { length: Math.floor(emailScale / tickStep) + 1 },
    (_, index) => index * tickStep,
  )
  if (emailTicks[emailTicks.length - 1] !== emailScale) emailTicks.push(emailScale)
  const channelConfig = Object.fromEntries(
    visibleChannels.map((channel) => [
      channel,
      {
        label: channel === 'other' ? 'Other' : CHANNEL_META[channel].label,
        color: theme.channel[channel],
      },
    ]),
  ) as ChartConfig
  channelConfig.previousTotal = { label: 'Previous period', color: theme.axis }
  channelConfig.count = { label: 'Total', color: theme.axis }
  const scored = stats ? stats.scoreDistribution.hot + stats.scoreDistribution.warm + stats.scoreDistribution.cold : 0
  const attentionTotal = (stats?.pending ?? 0) + (isEnabled('whatsapp') ? stats?.waUnavailable ?? 0 : 0)
  const deltaLabel = `vs previous ${days} days`
  const metric = (now?: number, then?: number) =>
    now === undefined || then === undefined ? undefined : change(now, then)
  const metricItems = [
    {
      icon: Users,
      label: 'New leads',
      now: current?.newLeads,
      before: previous?.newLeads,
      trend: (charts?.msgsByDay ?? []).map((day) => day.newLeads),
    },
    {
      icon: Send,
      label: 'Confirmed messages',
      now: charts?.msgsByDay.reduce((sum, day) => sum + day.count, 0) ?? current?.messagesSent,
      before:
        charts?.msgsByDay.reduce((sum, day) => sum + day.previousTotal, 0) ??
        previous?.messagesSent,
      trend: (charts?.msgsByDay ?? []).map((day) => day.count),
    },
    {
      icon: MessageSquare,
      label: 'Leads contacted',
      now: current?.contactedLeads,
      before: previous?.contactedLeads,
      trend: (charts?.msgsByDay ?? []).map((day) => day.contactedLeads),
    },
    {
      icon: TrendingUp,
      label: 'Leads replied',
      now: current?.repliedLeads,
      before: previous?.repliedLeads,
      trend: (charts?.msgsByDay ?? []).map((day) => day.repliedLeads),
    },
  ]
  const widgets = {
    messages: (
      <WidgetCard
        title="Confirmed messages"
        description={`Daily confirmed messages by channel, with the previous ${days} days aligned by day.`}
        rows={messageRows}
        loading={chartsQuery.isLoading}
        error={chartsQuery.isError}
        onRetry={() => chartsQuery.refetch()}
      >
        <ChartContainer
          config={channelConfig}
          className="h-64 w-full"
          role="img"
          aria-label="Messages sent by channel each day"
        >
          <ComposedChart
            data={charts?.msgsByDay ?? []}
            margin={{ top: 8, right: 8, bottom: 4, left: 8 }}
            accessibilityLayer
          >
            <CartesianGrid stroke={theme.grid} vertical={false} />
            <XAxis
              dataKey="day"
              tickFormatter={(value: string) => formatDate(value, 'short')}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              width={48}
              tickMargin={6}
            />
            <ChartTooltip
              cursor={{ stroke: theme.axis, strokeWidth: 1 }}
              itemSorter={(item) => seriesOrder.indexOf(String(item.dataKey))}
              content={
                <ChartTooltipContent
                  indicator="line"
                  labelFormatter={(value) => formatDate(String(value), 'short')}
                />
              }
            />
            <ChartLegend
              itemSorter={(item) => seriesOrder.indexOf(String(item.dataKey))}
              content={<ChartLegendContent />}
            />
            {visibleChannels.map((channel) => (
              <Bar
                key={channel}
                name={channel === 'other' ? 'Other' : CHANNEL_META[channel].label}
                dataKey={channel}
                stackId="sent"
                fill={theme.channel[channel]}
                fillOpacity={0.9}
                stroke="none"
                strokeWidth={2}
                maxBarSize={36}
              />
            ))}
            <Line
              dataKey="count"
              name="Total"
              stroke="transparent"
              dot={false}
              activeDot={false}
              legendType="none"
            />
            <Line
              name="Previous period"
              type="monotone"
              dataKey="previousTotal"
              stroke={theme.axis}
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              activeDot={{ r: 4, stroke: theme.tooltipSurface, strokeWidth: 2 }}
            />
          </ComposedChart>
        </ChartContainer>
      </WidgetCard>
    ),
    attention: (
      <SectionCard title="Needs attention" description="Current queues and contact availability.">
        {statsQuery.isError ? (
          <ErrorState title="Could not check the queue" onRetry={() => statsQuery.refetch()} />
        ) : !stats ? (
          <LoadingState label="Checking the queue…" />
        ) : attentionTotal === 0 ? (
          <EmptyState
            compact
            icon={Inbox}
            title="Queue clear"
            description="No messages are queued or sending."
            action={
              <Button asChild variant="secondary" size="sm">
                <Link to="/leads">Browse leads</Link>
              </Button>
            }
          />
        ) : (
          <div className="-mx-2 space-y-0.5">
            {stats.pending > 0 && (
              <AttentionRow
                icon={Clock}
                label="Queued or sending"
                count={stats.pending}
                tone="info"
                to="/leads?hasQueuedMessages=true"
              />
            )}
            {isEnabled('whatsapp') && stats.waUnavailable > 0 && (
              <AttentionRow
                icon={PhoneOff}
                label="WhatsApp unavailable"
                count={stats.waUnavailable}
                tone="warning"
                to="/leads?status=wa_unavailable"
              />
            )}
          </div>
        )}
        {stats ? (
          <div className="mt-5 border-t border-border pt-4">
            <p className="text-xs font-semibold text-text-secondary">Engagement · {formatCount(scored)} of {formatCount(stats.totalLeads)} leads rated</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(['hot', 'warm', 'cold'] as const).map((tier) => (
                <div key={tier} className="rounded-md border border-border px-2 py-2">
                  <p className="text-base font-semibold">
                    {formatCount(stats.scoreDistribution[tier] ?? 0)}
                  </p>
                  <p className="text-xs capitalize text-text-muted">{tier}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </SectionCard>
    ),
    pipeline: (
      <WidgetCard
        title="Pipeline"
        description="Current pipeline · all leads. The bar shows shares within the active path."
        rows={stageRows.map((s) => ({ stage: labelFor(s.status), leads: s._count.id }))}
        loading={chartsQuery.isLoading}
        error={chartsQuery.isError}
        onRetry={() => chartsQuery.refetch()}
      >
        {stages.length ? (
          <StageDistribution stages={stages} formatValue={formatCount} />
        ) : (
          <EmptyState
            compact
            icon={Users}
            title="No leads in view"
            description="Your pipeline will show how leads move through each stage."
            action={
              <Button asChild variant="secondary" size="sm">
                <Link to={canImport ? '/import' : '/leads'}>
                  {canImport ? 'Import leads' : 'View leads'}
                </Link>
              </Button>
            }
          />
        )}
      </WidgetCard>
    ),
    email: !isEnabled('email') ? null : (
      <WidgetCard
        title="Email template reply rates"
        description={`Replies per recipient, last ${days} days. Small samples are not reliable performance estimates.`}
        rows={emailRows}
        loading={emailQuery.isLoading}
        error={emailQuery.isError}
        onRetry={() => emailQuery.refetch()}
      >
        {(email?.totals.sent ?? 0) < 10 ? (
          <div className="rounded-xl bg-surface-raised p-5">
            <p className="font-medium">Not enough data to compare templates</p>
            <p className="mt-2 text-sm text-text-secondary">
              {formatCount(email?.totals.replied ?? 0)} replies from{' '}
              {formatCount(email?.totals.sent ?? 0)} recipients in this period. Rates become more
              useful with a larger sample.
            </p>
            <Button asChild size="sm" variant="secondary" className="mt-3">
              <Link to={canCampaign ? '/campaigns' : '/inbox'}>
                {canCampaign ? 'Review campaigns' : 'Open inbox'}
              </Link>
            </Button>
          </div>
        ) : (
          <div className="grid min-w-0 grid-cols-[minmax(0,94px)_minmax(0,1fr)_110px] gap-1 sm:grid-cols-[minmax(0,136px)_minmax(0,1fr)_120px]">
            <div className="flex flex-col pb-[34px] pt-[26px]" style={{ height: emailChartHeight }}>
              {emailRows.map((row) => (
                <div key={row.variant} className="flex min-h-0 flex-1 items-center">
                  <span
                    className="block w-full truncate text-[11px] text-text-secondary"
                    title={row.variant}
                  >
                    {row.variant}
                  </span>
                </div>
              ))}
            </div>
            <ChartContainer
              config={{ rate: { label: 'Reply rate', color: theme.channel.email } }}
              className="min-w-0 w-full"
              style={{ height: emailChartHeight }}
              role="img"
              aria-label={`Email reply rates by template on a zero to ${emailScale} percent scale`}
            >
              <BarChart
                data={emailRows}
                layout="vertical"
                // Room on the right for the last tick label ("40%"), which
                // is centred on the plot edge and was clipped at 8px.
                margin={{ top: 26, right: 18, bottom: 4, left: 14 }}
                accessibilityLayer
              >
                <CartesianGrid stroke={theme.grid} horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, emailScale]}
                  ticks={emailTicks}
                  interval={0}
                  tickFormatter={(v: number) => `${v}%`}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10 }}
                />
                <YAxis type="category" dataKey="variant" hide width={0} />
                <ReferenceLine
                  x={average}
                  stroke={theme.axis}
                  strokeDasharray="3 3"
                  label={{
                    value: `Avg ${chartNumbers.percent(average)}`,
                    position: 'top',
                    fill: theme.axis,
                    fontSize: 10,
                  }}
                />
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      labelFormatter={(_, payload) => String(payload?.[0]?.payload?.variant ?? '')}
                    />
                  }
                />
                <Bar
                  dataKey="rate"
                  name="Reply rate"
                  fill={theme.channel.email}
                  barSize={20}
                  shape={(raw: unknown) => {
                    const mark = raw as {
                      x: number
                      y: number
                      width: number
                      height: number
                      fill: string
                    }
                    const middle = mark.y + mark.height / 2
                    return (
                      <g>
                        <line
                          x1={mark.x}
                          x2={mark.x + mark.width}
                          y1={middle}
                          y2={middle}
                          stroke={mark.fill}
                          strokeWidth={2}
                        />
                        <circle
                          cx={mark.x + mark.width}
                          cy={middle}
                          r={5}
                          fill={mark.fill}
                          stroke={theme.tooltipSurface}
                          strokeWidth={2}
                        />
                      </g>
                    )
                  }}
                />
              </BarChart>
            </ChartContainer>
            <div className="flex flex-col pb-[34px] pt-[26px]" style={{ height: emailChartHeight }}>
              {emailRows.map((row) => (
                <div
                  key={row.variant}
                  className="flex min-h-0 flex-1 items-center justify-end whitespace-nowrap text-right text-[11px] tabular-nums text-text-secondary"
                >
                  {chartNumbers.percent(row.rate)} · {row.replied}/{row.sent}
                </div>
              ))}
            </div>
          </div>
        )}
      </WidgetCard>
    ),
  }

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        title="Overview"
        description="Review open work, then compare activity across reporting periods."
        actions={
          <>
            {canConnect && (
              <Button variant="secondary" asChild>
                <Link to="/integrations/health">
                  <Activity className="size-4" aria-hidden />
                  Channel health
                </Link>
              </Button>
            )}
            <Button asChild>
              <Link to={canCampaign ? '/campaigns' : '/inbox'}>
                {canCampaign ? 'Open campaigns' : 'Open inbox'}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
          </>
        }
      />
      <SetupChecklist />
      {canViewHealth && canConnect && (activeChannels.length > 0 || !!health?.failedCount) && (
        <section aria-label="Channel health" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
          <h2 className="font-semibold">Channel health</h2>
          {activeChannels.map(id => (
            <span key={id} className={health?.channels?.[id] === 'error' ? 'text-warning' : 'text-text-secondary'}>
              {CHANNEL_META[id].label} · {health?.channels?.[id] === 'error' ? 'Needs attention' : 'Connected'}
            </span>
          ))}
          {!!health?.failedCount && canCampaign &&
            <Link to="/delivery" className="ml-auto text-accent hover:underline">
              Review {formatCount(health.failedCount)} failed deliveries · all time
            </Link>}
        </section>
      )}
      <WorkQueues />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Sales activity</h2>
          <p className="mt-1 text-xs text-text-secondary">
            Through today · Compared with the previous {days} days
          </p>
        </div>
        <div
          role="group"
          className="inline-flex rounded-lg border border-border bg-surface p-1"
          aria-label="Reporting period"
        >
          {([7, 14, 30] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setDays(value)}
              aria-pressed={days === value}
              className={cn(
                'rounded-md px-3 py-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-focus',
                days === value
                  ? 'bg-accent text-accent-fg'
                  : 'text-text-secondary hover:bg-surface-raised',
              )}
            >
              {value} days
            </button>
          ))}
        </div>
      </div>

      {statsQuery.isError ? (
        <ErrorState title="Could not load overview" onRetry={() => statsQuery.refetch()} />
      ) : statsQuery.isLoading ? (
        <LoadingState variant="page" />
      ) : (
        <div
          className={cn(
            'grid grid-cols-2 gap-3 xl:grid-cols-4',
            statsQuery.isFetching && 'opacity-70',
          )}
        >
          {metricItems.map((item) => {
            const delta = metric(item.now, item.before)
            return (
              <MetricCard
                key={item.label}
                className="rounded-lg [&>div:first-child>p]:whitespace-normal"
                icon={item.icon}
                label={item.label}
                value={item.now ?? '—'}
                delta={
                  delta === undefined
                    ? undefined
                    : { value: delta, label: deltaLabel, neutral: true }
                }
                hint={item.before === 0 ? 'No activity in previous period' : undefined}
                trend={item.trend}
              />
            )
          })}
        </div>
      )}
      <p className="text-xs text-text-secondary">
        Chart data refreshed{' '}
        {chartsQuery.dataUpdatedAt ? new Date(chartsQuery.dataUpdatedAt).toLocaleTimeString() : '—'}{' '}
        · {Intl.DateTimeFormat().resolvedOptions().timeZone.replace('Asia/Calcutta', 'Asia/Kolkata')}. Confirmed messages currently have
        sent, delivered or read status. Delivery failures are separate.
      </p>
      <DashboardLayout page="overview" widgets={widgets} />
    </div>
  )
}
