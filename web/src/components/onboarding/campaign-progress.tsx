import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, RefreshCw, Mail, MessageCircle, Users, FileText } from 'lucide-react'
import { api } from '@/api/client'
import { onboardingApi, onboardingStatusQuery } from '@/api/endpoints/onboarding'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'

type Progress = {
  email: number
  whatsapp: number
  hasLaunch: boolean
  leads: number
  imported: { imported: number; duplicates: number; failed: number } | null
  emailReply: string | null
  whatsappReply: string | null
  campaign: { id: number; name: string; pending: number; reviewedAt: string | null } | null
}

export function useCampaignProgress(enabled = true) {
  const { user, dashboardScope } = useAuthStore()
  return useQuery({
    queryKey: ['onboarding-progress', dashboardScope],
    enabled: enabled && user?.role === 'admin',
    refetchOnMount: 'always',
    retry: false,
    meta: { silent: true },
    queryFn: async () => {
      const result = await api.get<Progress>('/onboarding/progress')
      if (!result || ![result.email, result.whatsapp, result.leads].every(Number.isInteger)) {
        throw new Error('Incomplete progress report')
      }
      return result
    },
  })
}

function RestoreChecklist() {
  const client = useQueryClient()
  const restore = useMutation({
    mutationFn: () => onboardingApi.dismiss(false),
    onSuccess: () => client.invalidateQueries({ queryKey: onboardingStatusQuery.queryKey }),
    retry: false,
  })
  return (
    <div className="space-y-1 text-xs text-text-secondary">
      <p>
        The overview checklist is hidden. Restore it for admins preparing the workspace’s first
        campaign.
      </p>
      <Button
        variant="ghost"
        size="sm"
        pending={restore.isPending}
        onClick={() => restore.mutate()}
      >
        Restore checklist
      </Button>
      {restore.isError && (
        <p role="alert" className="text-danger">
          Could not restore the checklist. Try again.
        </p>
      )}
    </div>
  )
}

const seen = (value: string | null) =>
  value ? 'Last inbound · ' + new Date(value).toLocaleDateString() : 'No inbound evidence yet'

export function CampaignProgress({
  query,
  dismissed,
  profile,
}: {
  query: ReturnType<typeof useCampaignProgress>
  dismissed: boolean
  profile: boolean
}) {
  const {isEnabled}=useWorkspaceChannels()
  const { data, isError, isFetching, refetch } = query
  const demo = useAuthStore((s) => s.dashboardScope === 'demo')
  if (!data || isError)
    return (
      <div className="space-y-3 text-sm">
        <p role="status">
          {isError
            ? 'Could not verify campaign progress. Saved settings are unchanged.'
            : 'Checking workspace progress…'}
        </p>
        {isError && (
          <Button size="sm" variant="secondary" onClick={() => void refetch()}>
            Check again
          </Button>
        )}
      </div>
    )
  const { email, whatsapp, emailReply, whatsappReply, leads, imported, campaign } = data
  const rows = [
    {
      title: 'Email',
      icon: Mail,
      done: email > 0,
      metric: email + (email === 1 ? ' connected sender' : ' connected senders'),
      detail: email
        ? seen(emailReply) +
          '. Check delivery in an inbox you own, then reply and confirm it arrives.'
        : 'Connect an email account and verify sending. Check receiving separately.',
      action: email ? 'Check email' : 'Connect email',
      link: '/integrations/email?setup=campaign',
    },
    {
      title: 'WhatsApp',
      icon: MessageCircle,
      done: whatsapp > 0,
      metric: whatsapp + ' configured for outreach',
      detail: whatsapp
        ? seen(whatsappReply) +
          '. Check an approved template on your own number and confirm a reply in Inbox.'
        : 'Connect a Meta or YCloud outreach number and check its webhook.',
      action: whatsapp ? 'Check WhatsApp' : 'Connect WhatsApp',
      link: '/integrations/whatsapp/configure?setup=campaign',
    },
    {
      title: 'Contacts',
      icon: Users,
      done: leads > 0,
      metric: leads + (leads === 1 ? ' lead' : ' leads') + ' in this workspace',
      detail:
        (imported
          ? 'Last CSV · ' +
            imported.imported +
            ' added, ' +
            imported.duplicates +
            (imported.duplicates === 1 ? ' duplicate, ' : ' duplicates, ') +
            imported.failed +
            ' failed. '
          : '') +
        (leads
          ? 'Check consent and address quality before selecting recipients.'
          : 'Preview a CSV of opted-in contacts. A source alone does not add leads.'),
      action: leads ? 'Check leads' : 'Import CSV',
      link: leads ? '/leads?setup=campaign' : '/import?setup=campaign',
    },
    {
      title: 'Latest draft',
      icon: FileText,
      done: !!campaign?.reviewedAt,
      metric: campaign?.name ?? 'No draft yet',
      detail: campaign?.reviewedAt
        ? 'Setup review recorded on ' +
          new Date(campaign.reviewedAt).toLocaleDateString() +
          '. Launch requires separate approval.'
        : campaign?.pending
          ? campaign.pending +
            ' pending. Check the sender, copy, consent and recipients, then record a setup review.'
          : campaign
            ? 'Add eligible recipients before reviewing this draft.'
            : 'Choose a sender and audience. Saving a draft sends nothing.',
      action: campaign
        ? campaign.reviewedAt
          ? 'Open draft'
          : campaign.pending
            ? 'Review draft'
            : 'Prepare audience'
        : 'Create draft',
      link: campaign
        ? '/campaigns?id=' + campaign.id + '&setup=campaign'
        : '/campaigns?create=1&setup=campaign',
    },
  ].filter(row=>!['WhatsApp','Email'].includes(row.title)||isEnabled(row.title))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          First campaign · {rows.filter((r) => r.done).length} of {rows.length}
        </h2>
        <Button variant="secondary" size="sm" disabled={isFetching} onClick={() => void refetch()}>
          <RefreshCw className="size-3.5" aria-hidden />
          Refresh checks
        </Button>
      </div>
      <p className="text-sm text-text-secondary">
        {demo ? 'Sample data resets on reload. ' : ''}Use one or both channels. Connection counts
        and past receipts cannot confirm a new delivery. No tests run automatically.
      </p>
      {!profile && (
        <Link className="inline-block text-sm text-accent underline" to="/setup?step=business">
          Complete your business and sender name
        </Link>
      )}
      <ul className="divide-y divide-border">
        {rows.map(({ title, icon: Icon, done, metric, detail, action, link }) => (
          <li key={title} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4">
            <div className="min-w-0 flex-1 basis-60">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Icon className="size-4 text-text-muted" aria-hidden />
                {title}
                {done && (
                  <>
                    <Check aria-hidden className="size-4 text-success" />
                    <span className="sr-only">Confirmed</span>
                  </>
                )}
              </div>
              <p className="mt-1 break-words text-sm">{metric}</p>
              <p className="mt-1 text-xs leading-5 text-text-secondary">{detail}</p>
            </div>
            <Button asChild variant={done ? 'secondary' : 'primary'} size="sm">
              <Link to={link}>
                {action}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </Button>
          </li>
        ))}
      </ul>
      {dismissed && !data.hasLaunch && <RestoreChecklist />}
    </div>
  )
}

type Review = { token: string; recipientCount: number }
export function RecordSetupReview({ id, review }: { id: number; review: Review | null }) {
  const { user, dashboardScope } = useAuthStore()
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: async (token: string) => {
      const result = await api.post<{ reviewedAt: string }>(
        '/onboarding/progress/' + id + '/review',
        { confirmed: true, reviewToken: token },
      )
      if (!result?.reviewedAt) throw new Error('Review unavailable')
      return token
    },
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ['onboarding-progress', dashboardScope] }),
    retry: false,
    networkMode: 'always',
  })
  if (user?.role !== 'admin' || !review?.recipientCount) return null
  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-surface-raised p-4 text-sm"
      aria-label="Setup review"
    >
      <h3 className="font-semibold">Setup review</h3>
      {save.data === review.token ? (
        <>
          <p role="status">Review recorded. The draft was not launched.</p>
          <Button asChild size="sm">
            <Link to="/setup?step=campaign">Back to setup checks</Link>
          </Button>
        </>
      ) : (
        <>
          <p className="text-xs text-text-secondary">
            This records a checkpoint only. It does not schedule, approve or send the campaign.
          </p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1 accent-accent"
              checked={confirmed === review.token}
              onChange={(e) => setConfirmed(e.target.checked ? review.token : null)}
            />
            I checked the message, sender, consent and {review.recipientCount} pending{' '}
            {review.recipientCount === 1 ? 'recipient' : 'recipients'}.
          </label>
          <Button
            size="sm"
            variant="secondary"
            disabled={confirmed !== review.token}
            pending={save.isPending}
            onClick={() => save.mutate(review.token)}
          >
            Record review only
          </Button>
          {save.isError && (
            <p role="alert" className="text-danger">
              Could not record this review. Return to setup and reopen the latest draft.
            </p>
          )}
        </>
      )}
    </section>
  )
}
