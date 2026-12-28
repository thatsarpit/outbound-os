/** The campaign detail drawer. Extracted from campaigns.tsx. */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuthStore } from '@/stores/auth-store'
import { RecordSetupReview } from '@/components/onboarding/campaign-progress'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart3, Mail, X } from 'lucide-react'
import { campaignsApi } from '@/api/endpoints/campaigns'
import { emailSendersApi } from '@/api/endpoints/email'
import { whatsappApi } from '@/api/endpoints/whatsapp'
import type { Campaign } from '@/api/types'
import { Button, DrawerShell, LoadingState } from '@/components/ui'
import { ConfirmDialog } from '@/components/ui/dialog'
import { cn, formatCount, formatDate, formatRelativeTime } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import { CampaignAnalytics } from './campaign-analytics'
import { CampaignSchedulePanel } from './campaign-schedule-panel'
import {
  num,
  percent,
  normalizeStatus,
  StatusMark,
  ChannelMark,
  ProgressBar,
  campaignLeadDot,
  Panel,
} from './campaign-shared'

export function CampaignDetailDrawer({
  campaign,
  onClose,
  onEdit,
}: {
  campaign: Campaign
  onClose: () => void
  onEdit: () => void
}) {
  const [page, setPage] = useState(1)
  const queryClient = useQueryClient()
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const remove = useMutation({
    mutationFn: () => campaignsApi.remove(campaign.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] })
      onClose()
      toast.success('Draft discarded')
    },
  })
  const usesEmail = campaign.channel === 'email' || campaign.channel === 'both'
  const usesWhatsApp = campaign.channel === 'whatsapp' || campaign.channel === 'both'
  const emailSenderId = campaign.emailSenderAccountId ?? campaign.senderAccountId
  const whatsappSenderId = campaign.whatsappSenderAccountId ?? (campaign.channel === 'whatsapp' ? campaign.senderAccountId : null)
  const emailAccounts = useQuery({
    queryKey: ['campaign-senders'], queryFn: async () => (await emailSendersApi.list()) || [],
    enabled: usesEmail && Boolean(emailSenderId),
  })
  const whatsappAccounts = useQuery({
    queryKey: ['campaign-whatsapp-senders'], queryFn: async () => (await whatsappApi.list()) || [],
    enabled: usesWhatsApp && Boolean(whatsappSenderId),
  })
  const populate = useMutation({
    mutationFn: () => campaignsApi.populate(campaign.id),
    onSuccess: async () => {
      setPage(1)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
        queryClient.invalidateQueries({ queryKey: ['campaign-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['campaign-leads', campaign.id] }),
      ])
      toast.success('Recipients added to draft')
    },
  })
  const {
    data: response,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['campaign-leads', campaign.id, campaign.updatedAt, page],
    queryFn: async () => {
      const res = await campaignsApi.getLeads(campaign.id, {
        page, limit: 50,
        launchReview: ['draft', 'paused', 'scheduled'].includes(campaign.status) ? 1 : undefined,
      })
      if (!res || !Array.isArray(res.leads)) throw new Error('Could not load campaign recipients.')
      return res
    },
  })

  const campaignLeads = response?.leads ?? []

  const testSendMutation = useMutation({
    mutationFn: () => campaignsApi.testSend(campaign.id),
    onSuccess: (data) => {
      toast.success(data?.sentTo ? `Test email sent to ${data.sentTo}` : 'Test email sent')
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Test send failed')
    },
  })

  const totalLeads = num(campaign.totalLeads)
  const sentCount = num(campaign.sentCount)
  const replyCount = num(campaign.replyCount)
  const failedCount = num(campaign.failedCount)
  const hasAB = Boolean(campaign.variantBTemplate)
  const aRate =
    num(campaign.variantACount) > 0
      ? `${percent(num(campaign.variantAReplies), num(campaign.variantACount)).toFixed(1)}%`
      : '—'
  const bRate =
    num(campaign.variantBCount) > 0
      ? `${percent(num(campaign.variantBReplies), num(campaign.variantBCount)).toFixed(1)}%`
      : '—'
  const deliveryRate = percent(sentCount, totalLeads)
  const replyRate = percent(replyCount, sentCount)
  const [params] = useSearchParams()
  const admin = useAuthStore((state) => state.user?.role === 'admin')
  const setupReview = admin && params.get('setup') === 'campaign' && campaign.status === 'draft' && campaign.channel !== 'imessage'
  const canTestSend = !setupReview &&
    (campaign.channel === 'email' || campaign.channel === 'both') &&
    Boolean(campaign.emailSenderAccountId || campaign.senderAccountId) &&
    normalizeStatus(campaign.status) === 'draft'

  return (
    <DrawerShell title={campaign.name} onClose={onClose}>
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-surface px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-text-primary">{campaign.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <StatusMark status={campaign.status} />
              <ChannelMark channel={campaign.channel} />
            </div>
            {campaign.description && (
              <p className="mt-1 truncate text-[11px] text-text-muted">{campaign.description}</p>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {campaign.status === 'draft' && (
            <div className="flex flex-wrap gap-2">
              {!campaign.waTemplateConfig && <Button variant="secondary" size="sm" onClick={onEdit}>Edit draft</Button>}
              <Button variant="ghost" size="sm" onClick={() => { remove.reset(); setConfirmDiscard(true) }}>Discard draft</Button>
            </div>
          )}
          {campaign.status === 'draft' && campaign.totalLeads === 0 && !campaign.waTemplateConfig && (
            <Panel title="Prepare the audience">
              <p className="mb-3 text-sm text-text-secondary">Add eligible leads from this draft’s filters, then review the recipient list below.</p>
              <Button pending={populate.isPending} onClick={() => populate.mutate()}>Add eligible recipients</Button>
              {populate.error && <p role="alert" className="mt-2 text-sm text-danger">{populate.error.message}</p>}
            </Panel>
          )}
          {setupReview ? (
            <RecordSetupReview
              id={campaign.id}
              review={!isError && response?.campaignUpdatedAt === campaign.updatedAt ? response.launchReview ?? null : null}
            />
          ) : (
            <CampaignSchedulePanel
              campaign={campaign}
              review={!isError && response?.campaignUpdatedAt === campaign.updatedAt ? response.launchReview ?? null : null}
              recipientCountries={response?.recipientCountries ?? campaignLeads.map(({ lead }) => lead?.country)}
            />
          )}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-3">
            <DrawerStat label="Audience" value={formatCount(totalLeads)} />
            <DrawerStat label="Accepted by provider" value={formatCount(campaign.delivery?.accepted ?? sentCount)} />
            <DrawerStat label="Delivered" value={campaign.delivery ? formatCount(campaign.delivery.delivered) : '—'} />
            <DrawerStat
              label="Delivery failed"
              value={formatCount(campaign.delivery?.failed ?? failedCount)}
              tone={failedCount > 0 ? 'danger' : undefined}
            />
            <DrawerStat label="Awaiting delivery confirmation" value={campaign.delivery ? formatCount(campaign.delivery.awaitingConfirmation) : '—'} />
            <DrawerStat label="Replies" value={formatCount(replyCount)} />
            <DrawerStat label="Reply rate" value={`${replyRate.toFixed(1)}%`} />
            <DrawerStat label="Read" value={campaign.delivery ? formatCount(campaign.delivery.read) : '—'} />
            {campaign.delivery && campaign.delivery.unconfirmed > 0 && (
              <DrawerStat label="Submission unconfirmed" value={formatCount(campaign.delivery.unconfirmed)} />
            )}
          </div>

          <p className="text-xs text-text-muted">Accepted means the provider accepted submission. Check delivery and failure counts to see what reached recipients.</p>

          <div>
            <div className="flex items-baseline justify-between text-[11px] text-text-muted">
              <span>Sending progress</span>
              <span className="tabular-nums">
                {formatCount(sentCount)} / {formatCount(totalLeads)}
              </span>
            </div>
            <ProgressBar className="mt-1.5" value={deliveryRate} />
          </div>

          <CampaignAnalytics campaign={campaign} key={campaign.id} />

          {canTestSend && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => testSendMutation.mutate()}
              pending={testSendMutation.isPending}
              pendingLabel="Sending…"
              leftIcon={<Mail className="h-3.5 w-3.5" />}
            >
              Send a test email to yourself
            </Button>
          )}

          <Panel title="Details">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              {campaign.status !== 'scheduled' && campaign.scheduledAt && (
                <>
                  <dt className="text-text-muted">Scheduled for</dt>
                  <dd className="text-text-primary">{formatDate(campaign.scheduledAt, 'long')}</dd>
                </>
              )}
              <dt className="text-text-muted">Started</dt>
              <dd className="text-text-primary">
                {campaign.startedAt ? formatRelativeTime(campaign.startedAt) : 'Not started'}
              </dd>
              <dt className="text-text-muted">Completed</dt>
              <dd className="text-text-primary">
                {campaign.completedAt ? formatRelativeTime(campaign.completedAt) : 'Not completed'}
              </dd>
              <dt className="text-text-muted">Created</dt>
              <dd className="text-text-primary">
                {campaign.createdAt ? formatRelativeTime(campaign.createdAt) : '—'}
              </dd>
              {usesEmail && (
                <>
                  <dt className="text-text-muted">Email sender</dt>
                  <dd className="break-words text-text-primary">
                    {emailSenderId
                      ? emailAccounts.data?.find(account => account.id === emailSenderId)?.email ?? (emailAccounts.isPending ? 'Checking…' : 'Sender unavailable')
                      : 'Assigned or available email account'}
                  </dd>
                </>
              )}
              {usesWhatsApp && (
                <>
                  <dt className="text-text-muted">WhatsApp sender</dt>
                  <dd className="break-words text-text-primary">
                    {whatsappSenderId
                      ? whatsappAccounts.data?.find(account => account.id === whatsappSenderId)?.name ?? (whatsappAccounts.isPending ? 'Checking…' : 'Sender unavailable')
                      : 'Assigned or available WhatsApp account'}
                  </dd>
                </>
              )}
              {campaign.emailSubject && (
                <>
                  <dt className="text-text-muted">Subject</dt>
                  <dd className="break-words text-text-primary">{campaign.emailSubject}</dd>
                </>
              )}
            </dl>
          </Panel>

          {hasAB && (
            <Panel title="A/B results">
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    [
                      'Variant A',
                      aRate,
                      num(campaign.variantACount),
                      num(campaign.variantAReplies),
                    ],
                    [
                      'Variant B',
                      bRate,
                      num(campaign.variantBCount),
                      num(campaign.variantBReplies),
                    ],
                  ] as const
                ).map(([label, rate, sent, replies]) => (
                  <div key={label} className="rounded-md border border-border bg-surface p-3">
                    <p className="flex items-center gap-1.5 text-[11px] text-text-muted">
                      <BarChart3 aria-hidden="true" className="h-3 w-3" />
                      {label}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums tracking-tight">{rate}</p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-text-muted">
                      {formatCount(sent)} sent &middot; {formatCount(replies)} replies
                    </p>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          <Panel title="Message template">
            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface p-3 font-mono text-[12px] leading-5 text-text-primary">
              {campaign.messageTemplate || 'No message template saved.'}
            </pre>
          </Panel>

          {campaign.targetFilter && !campaign.waTemplateConfig && (
            <Panel title="Target filter">
              <pre className="overflow-x-auto rounded-md border border-border bg-surface p-3 font-mono text-[11px] leading-5 text-text-secondary">
                {campaign.targetFilter}
              </pre>
            </Panel>
          )}

          <Panel title={`Campaign leads (${formatCount(response?.total ?? campaignLeads.length)})`}>
            {isLoading ? (
              <LoadingState label="Loading populated leads…" />
            ) : isError ? (
              <Button variant="secondary" onClick={() => void refetch()}>
                Retry loading recipients
              </Button>
            ) : campaignLeads.length > 0 ? (
              <ul className="max-h-64 divide-y divide-border-subtle overflow-y-auto rounded-md border border-border bg-surface">
                {campaignLeads.map((campaignLead) => (
                  <li
                    key={campaignLead.id}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-text-primary">
                        {campaignLead.lead?.name || 'Unknown lead'}
                        {campaignLead.lead?.mobile && (
                          <span className="ml-2 tabular-nums text-text-muted">
                            {campaignLead.lead.mobile}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] text-text-muted">
                        {campaignLead.sentAt
                          ? `Sent ${formatRelativeTime(campaignLead.sentAt)}`
                          : campaignLead.skipReason ||
                            (campaignLead.status === 'pending'
                              ? 'Queued for send'
                              : 'No confirmed send')}
                      </p>
                    </div>
                    <span className="flex shrink-0 items-center gap-2 text-[11px] text-text-secondary">
                      {hasAB && <span className="text-text-muted">{campaignLead.variant}</span>}
                      <span className="inline-flex items-center gap-1.5 capitalize">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            campaignLeadDot(campaignLead.status),
                          )}
                        />
                        {campaignLead.status}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-text-secondary">
                No leads are populated yet. Populate the campaign to see delivery state, variants
                and send timing.
              </p>
            )}
            {(response?.pages ?? 1) > 1 && (
              <nav
                aria-label="Campaign recipient pages"
                className="mt-3 flex items-center justify-between gap-2 text-xs"
              >
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </Button>
                <span>
                  Page {page} of {response?.pages}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= (response?.pages ?? 1)}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </Button>
              </nav>
            )}
          </Panel>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Discard this draft?"
        description="The draft and its prepared audience will be removed."
        confirmLabel="Discard draft"
        destructive
        isLoading={remove.isPending}
        onConfirm={() => remove.mutate()}
      >
        {remove.error && <p role="alert" className="text-sm text-danger">{remove.error.message}</p>}
      </ConfirmDialog>
    </DrawerShell>
  )
}

function DrawerStat({ label, value, tone }: { label: string; value: string; tone?: 'danger' }) {
  return (
    <div className="bg-surface px-3 py-2.5">
      <p
        className={cn(
          'text-base font-semibold tabular-nums tracking-tight',
          tone === 'danger' ? 'text-danger' : 'text-text-primary',
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-text-muted">{label}</p>
    </div>
  )
}
