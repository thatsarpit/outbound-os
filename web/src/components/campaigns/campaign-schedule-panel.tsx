import { EmailRotation } from './email-rotation'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock } from 'lucide-react'
import { api, ApiClientError } from '@/api/client'
import type { Campaign } from '@/api/types'
import { campaignsApi } from '@/api/endpoints/campaigns'
import { Button, Input } from '@/components/ui'
import { workspaceWallTimeToUtc } from '@/lib/mobile-workspace-time'
import { useAuthStore } from '@/stores/auth-store'
import { campaignClock, campaignTiming } from '@/lib/campaign-timing'
import { toast } from '@/stores/toast-store'

const recipientCities: Record<string, string[]> = {
  'united kingdom': ['Europe/London'],
  uk: ['Europe/London'],
  gb: ['Europe/London'],
  australia: [
    'Australia/Sydney',
    'Australia/Brisbane',
    'Australia/Adelaide',
    'Australia/Darwin',
    'Australia/Perth',
  ],
  au: [
    'Australia/Sydney',
    'Australia/Brisbane',
    'Australia/Adelaide',
    'Australia/Darwin',
    'Australia/Perth',
  ],
  india: ['Asia/Kolkata'],
  canada: ['America/Toronto', 'America/Vancouver'],
  'united states': ['America/New_York', 'America/Los_Angeles'],
  'united arab emirates': ['Asia/Dubai'],
  'new zealand': ['Pacific/Auckland'],
  'south africa': ['Africa/Johannesburg'],
  france: ['Europe/Paris'],
  germany: ['Europe/Berlin'],
  ireland: ['Europe/Dublin'],
}

function formatTime(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone,
  }).format(date)
}

function formatSendingHour(hour: number) {
  return `${String(hour).padStart(2, '0')}:00`
}

export function CampaignSchedulePanel({
  campaign,
  review,
  recipientCountries = [],
}: {
  campaign: Campaign
  review: { token: string; recipientCount: number } | null
  recipientCountries?: Array<string | null | undefined>
}) {
  const [later, setLater] = useState(false)
  const [time, setTime] = useState('')
  const [confirmedRevision, setConfirmedRevision] = useState<string | null>(null)
  const [overrideRevision, setOverrideRevision] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const scope = useAuthStore((state) => state.dashboardScope)
  const isPreview = scope === 'demo'
  const queryClient = useQueryClient()
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const windowQuery = useQuery({
    queryKey: ['campaign-sending-window', scope],
    queryFn: campaignsApi.sendingWindow,
    enabled: ['draft', 'paused', 'scheduled'].includes(campaign.status),
    refetchInterval: 30_000,
    retry: 1,
  })
  const preflight = useQuery({
    queryKey: ['campaign-preflight', scope, campaign.id, review?.token],
    enabled: ['draft', 'paused', 'scheduled'].includes(campaign.status),
    queryFn: async () => {
      if (isPreview) return { enabled: true, issues: [] }
      const result = await api.get<{
        enabled: boolean
        issues: { code: string; message: string }[]
      }>('/campaigns/' + campaign.id + '/preflight')
      if (!result || !Array.isArray(result.issues)) throw new Error('Preflight unavailable.')
      return result
    },
    retry: false,
    refetchInterval: 60000,
  })
  const rotationKey = JSON.stringify([scope, campaign.id, campaign.updatedAt])
  const [dirtyRotation, setDirtyRotation] = useState<string | null>(null)
  const unsavedRotation = dirtyRotation === rotationKey
  const blocked =
    unsavedRotation || !preflight.data || preflight.isError || preflight.data.issues.length > 0
  const sendingWindow = windowQuery.data ?? null
  const outsideWindow = sendingWindow?.insideWindow === false
  let scheduledAt: string | null = null
  let timeError: string | null = null
  if (time) {
    try {
      scheduledAt = workspaceWallTimeToUtc(time, timezone)
    } catch (error) {
      timeError = error instanceof Error ? error.message : 'Choose a valid launch time.'
    }
  }
  const revision = review?.token ?? null
  const reviewedRecipientCount = review?.recipientCount ?? null
  const confirmed = revision !== null && confirmedRevision === revision
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
      queryClient.invalidateQueries({ queryKey: ['campaign-detail'] }),
      queryClient.invalidateQueries({ queryKey: ['campaign-leads', campaign.id] }),
    ])
  }
  const schedule = useMutation({
    mutationFn: ({ token, date }: { token: string; date: string }) =>
      campaignsApi.schedule(campaign.id, date, timezone, token),
    onError: async (error) => {
      if (error instanceof ApiClientError && error.status === 409) {
        setConfirmedRevision(null)
        await refresh()
      }
    },
    onSuccess: async () => {
      toast.success('Campaign scheduled')
      setConfirmedRevision(null)
      setEditing(false)
      setLater(false)
      setTime('')
      await refresh()
    },
  })
  const start = useMutation({
    mutationFn: ({ token, override }: { token: string; override: boolean }) =>
      campaignsApi.start(campaign.id, token, override),
    onError: async (error) => {
      if (error instanceof ApiClientError && error.status === 409) {
        setConfirmedRevision(null)
        setOverrideRevision(null)
        void windowQuery.refetch()
        await refresh()
      }
    },
    onSuccess: async () => {
      toast.success(isPreview ? 'Sample campaign started' : 'Campaign started')
      setConfirmedRevision(null)
      setOverrideRevision(null)
      await refresh()
    },
  })
  const cancel = useMutation({
    mutationFn: () => campaignsApi.cancelSchedule(campaign.id),
    onSuccess: async () => {
      toast.success('Schedule cancelled')
      setEditing(false)
      setLater(false)
      setConfirmedRevision(null)
      setTime('')
      await refresh()
    },
  })
  const scheduled = campaign.status === 'scheduled'
  const missed =
    campaign.status === 'paused' &&
    campaign.scheduleTimezone &&
    campaign.scheduleError &&
    !campaign.startedAt
  if (!['draft', 'scheduled', 'paused'].includes(campaign.status)) return null
  const canStart = campaign.status === 'draft' || campaign.status === 'paused'
  const canSchedule = campaign.status === 'draft' || missed || (scheduled && editing)
  const { schedule: scheduleOnly, immediate } = campaignTiming(
    Boolean(canStart),
    Boolean(canSchedule),
    later,
  )
  function resetReview() {
    setConfirmedRevision(null)
    setOverrideRevision(null)
  }
  function changeTiming(value: boolean) {
    setLater(value)
    setTime('')
    resetReview()
  }
  const date = scheduleOnly && scheduledAt ? new Date(scheduledAt) : null
  const validTime = date !== null && date.getTime() > Date.now()
  const scheduleHour =
    date && sendingWindow
      ? Number(
          new Intl.DateTimeFormat('en-GB', {
            hourCycle: 'h23',
            hour: 'numeric',
            timeZone: sendingWindow.timezone,
          }).format(date),
        )
      : null
  const scheduleInsideWindow =
    scheduleHour === null ||
    !sendingWindow ||
    (sendingWindow.start <= sendingWindow.end
      ? scheduleHour >= sendingWindow.start && scheduleHour < sendingWindow.end
      : scheduleHour >= sendingWindow.start || scheduleHour < sendingWindow.end)
  const canOverride = campaign.channel === 'whatsapp' && sendingWindow?.canOverride === true
  const launchOutsideWindow =
    immediate && outsideWindow && canOverride && revision !== null && overrideRevision === revision
  const nextOpenAt = sendingWindow?.nextOpenAt ? new Date(sendingWindow.nextOpenAt) : null
  const recipientTime = scheduleOnly
    ? validTime
      ? date
      : null
    : outsideWindow && !launchOutsideWindow
      ? nextOpenAt
      : new Date()
  const countries = [
    ...new Set(recipientCountries.map((country) => country?.trim().toLowerCase() ?? '')),
  ]
  const cities = [...new Set(countries.flatMap((country) => recipientCities[country] ?? []))]
  const pending = schedule.isPending || cancel.isPending || start.isPending
  const error = schedule.error || cancel.error || start.error
  return (
    <section
      aria-labelledby="campaign-schedule-title"
      className="space-y-3 rounded-lg border border-border bg-surface-raised p-4"
    >
      <h3
        id="campaign-schedule-title"
        className="flex items-center gap-2 text-sm font-semibold text-text-primary"
      >
        <CalendarClock aria-hidden="true" className="h-4 w-4" /> Campaign launch
      </h3>
      {['email', 'both'].includes(campaign.channel) && (
        <EmailRotation
          key={rotationKey}
          onDirty={(dirty) => {
            setDirtyRotation(dirty ? rotationKey : null)
            resetReview()
          }}
          scope={scope}
          campaign={campaign}
          pending={pending}
          onChange={async () => {
            resetReview()
            await refresh()
            void preflight.refetch()
          }}
        />
      )}
      {unsavedRotation && (
        <p role="status" className="text-sm">
          Save or discard sender changes before approving launch.
        </p>
      )}
      {(preflight.data?.enabled || preflight.isError) && (
        <div className="space-y-2 rounded-lg border border-border bg-surface p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>Campaign preflight</strong>
            <Button
              variant="secondary"
              size="sm"
              disabled={preflight.isFetching}
              onClick={() => {
                resetReview()
                void preflight.refetch()
              }}
            >
              Check again
            </Button>
          </div>
          {preflight.isError ? (
            <p role="alert">Checks unavailable. Refresh before launch.</p>
          ) : preflight.data?.issues.length ? (
            <ul role="alert" className="list-disc space-y-1 pl-4">
              {preflight.data?.issues.map((issue) => (
                <li key={issue.code}>{issue.message}</li>
              ))}
            </ul>
          ) : (
            <p>
              {isPreview
                ? 'Sample checks only. No messages will be sent.'
                : 'Local checks passed. Sender and recipient checks run again at launch.'}
            </p>
          )}
        </div>
      )}
      {isPreview && (
        <p className="text-xs text-text-muted">
          Sample schedules reset when you reload. Messaging is disabled in this preview.
        </p>
      )}
      {sendingWindow && (
        <div className="space-y-1 text-xs text-text-muted">
          <p>
            Workspace sending hours {formatSendingHour(sendingWindow.start)}–
            {formatSendingHour(sendingWindow.end)} · {sendingWindow.timezone}
          </p>
          {outsideWindow && nextOpenAt && (
            <p role="status" className="text-warning">
              Next available {formatTime(nextOpenAt, timezone)} in your timezone.
            </p>
          )}
        </div>
      )}
      {windowQuery.isError && (
        <p className="text-xs text-text-muted">
          Sending hours could not be loaded. Outbound OS will check the sending window at launch.
        </p>
      )}
      {campaign.scheduleError && (
        <p role="status" className="text-sm text-danger">
          {campaign.scheduleError}
        </p>
      )}
      {scheduled && campaign.scheduledAt && (
        <>
          <p className="text-sm text-text-primary">
            {new Intl.DateTimeFormat(undefined, {
              dateStyle: 'full',
              timeStyle: 'short',
              timeZone: campaign.scheduleTimezone || timezone,
            }).format(new Date(campaign.scheduledAt))}
            {' · '}
            {campaign.scheduleTimezone || timezone}
          </p>
          {!isPreview && (
            <p className="text-xs text-text-muted">
              {campaign.scheduleTimezone
                ? 'The server checks every minute. A launch missed by more than one hour pauses for review.'
                : 'Choose a new launch time to activate this schedule.'}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() => {
                setEditing(!editing)
                changeTiming(false)
              }}
            >
              {editing ? 'Close rescheduling' : 'Reschedule'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              pending={cancel.isPending}
              disabled={pending}
              onClick={() => cancel.mutate()}
            >
              Cancel schedule
            </Button>
          </div>
        </>
      )}
      {(canStart || canSchedule) && (
        <>
          {reviewedRecipientCount === null && campaign.totalLeads > 0 && (
            <p role="status" className="text-sm text-text-muted">
              Load the current recipient list to review this campaign.
            </p>
          )}
          {review && review.recipientCount > 0 ? (
            <>
              {canStart && canSchedule && (
                <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                  <legend className="mb-1 font-medium">Launch timing</legend>
                  {['Now', 'Schedule for later'].map((label, index) => (
                    <label key={label} className="flex min-h-10 items-center gap-2">
                      <input
                        type="radio"
                        name={`timing-${campaign.id}`}
                        checked={scheduleOnly === (index === 1)}
                        onChange={() => changeTiming(index === 1)}
                        disabled={pending}
                        className="size-4 accent-accent"
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              )}
              {scheduleOnly && (
                <Input
                  label="Launch date and time"
                  description={timezone}
                  type="datetime-local"
                  value={time}
                  disabled={pending}
                  onChange={(e) => {
                    setTime(e.target.value)
                    resetReview()
                  }}
                />
              )}
              {scheduleOnly && time && !validTime && (
                <p role="alert" className="text-xs text-danger">
                  {timeError || 'Choose a future launch time.'}
                </p>
              )}
              {scheduleOnly && validTime && date && (
                <div role="status" className="space-y-1 text-sm">
                  <p>Your time · {campaignClock(date, timezone)}</p>
                  {sendingWindow && (
                    <p>Workspace · {campaignClock(date, sendingWindow.timezone)}</p>
                  )}
                </div>
              )}
              {canSchedule && validTime && !scheduleInsideWindow && (
                <p role="alert" className="text-xs text-danger">
                  Choose a launch time inside workspace sending hours.
                </p>
              )}
              {recipientTime && cities.length > 0 && (
                <details className="text-xs text-text-muted">
                  <summary className="cursor-pointer py-1">
                    Local times in recipient regions
                  </summary>
                  <ul className="mt-1 space-y-1 pl-3">
                    {cities.map((city) => (
                      <li key={city}>
                        {city.slice(city.lastIndexOf('/') + 1).replace(/_/g, ' ')} ·{' '}
                        {formatTime(recipientTime, city)}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2">
                    Times are based on country and shown for representative cities.
                  </p>
                </details>
              )}
              <label className="flex items-start gap-2 text-sm text-text-secondary">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-accent"
                  checked={confirmed}
                  disabled={
                    blocked || pending || (scheduleOnly && (!validTime || !scheduleInsideWindow))
                  }
                  onChange={(e) => {
                    setConfirmedRevision(e.target.checked ? revision : null)
                    setOverrideRevision(null)
                  }}
                />
                <span>
                  I reviewed the {review.recipientCount} pending recipients, sending account,
                  message and timing.
                </span>
              </label>
              {immediate && outsideWindow && canOverride && (
                <label className="flex items-start gap-2 text-sm text-text-secondary">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 accent-accent"
                    checked={launchOutsideWindow}
                    disabled={blocked || !confirmed || pending}
                    onChange={(e) => setOverrideRevision(e.target.checked ? revision : null)}
                  />
                  <span>
                    Allow sending outside workspace hours for this campaign. This action is logged.
                  </span>
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                {immediate && (
                  <Button
                    size="sm"
                    variant={launchOutsideWindow ? 'danger' : 'primary'}
                    disabled={
                      blocked || !confirmed || pending || (outsideWindow && !launchOutsideWindow)
                    }
                    pending={start.isPending}
                    onClick={() =>
                      start.mutate({ token: review.token, override: launchOutsideWindow })
                    }
                  >
                    {launchOutsideWindow
                      ? 'Send now outside hours'
                      : campaign.status === 'paused'
                        ? 'Resume campaign'
                        : 'Start now'}
                  </Button>
                )}
                {scheduleOnly && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={
                      blocked || !validTime || !scheduleInsideWindow || !confirmed || pending
                    }
                    pending={schedule.isPending}
                    onClick={() => {
                      if (scheduledAt) schedule.mutate({ token: review.token, date: scheduledAt })
                    }}
                  >
                    {scheduled
                      ? 'Save new launch time'
                      : `Schedule ${review.recipientCount} ${review.recipientCount === 1 ? 'recipient' : 'recipients'}`}
                  </Button>
                )}
              </div>
            </>
          ) : (
            (reviewedRecipientCount ?? campaign.totalLeads) === 0 && (
              <p className="text-sm text-text-muted">
                Prepare and review pending recipients before launching.
              </p>
            )
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error.message}
        </p>
      )}
    </section>
  )
}
