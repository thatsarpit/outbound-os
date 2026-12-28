import { useOutreachChannels } from '@/hooks/use-outreach-channels'
import { useDeferredValue, useEffect, useState } from 'react'
import { EmailCheckBadge, useLeadEmailCheck } from '@/components/leads/lead-email-check'
import { verdictLabels, type EmailVerdict } from '@/lib/lead-verification'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Search, Users } from 'lucide-react'
import { leadsApi } from '@/api/endpoints/leads'
import { useMobileListScroll } from '@/hooks/use-mobile-list-scroll'
import { loadedMobileRows, nextMobilePage } from '@/lib/mobile-list'
import { useAuthStore } from '@/stores/auth-store'
import { LeadQuality } from '@/components/leads/lead-quality'
import { useOnlineStatus } from '@/hooks/use-online-status'
import { MobileLeadPanel } from '@/components/mobile/lead-panel'
import { MobileListSkeleton } from '@/components/mobile/loading-skeletons'
import {
  MobileError,
  MobileLoadMore,
  MobileRefresh,
  mobileButton,
  mobileInput,
  mobileLeadId,
  mobileSearchParams,
} from '@/components/mobile/mobile-shared'

export default function MobileLeadsPage() {
  const { dashboardScope, user } = useAuthStore()
  const online = useOnlineStatus()
  const canManageCampaigns = user?.role === 'admin' || user?.role === 'manager'
  const [params, setParams] = useSearchParams()
  const { isEnabled } = useOutreachChannels()
  const showEmail = isEnabled('email')
  const canCheck = showEmail && user?.role === 'admin' && dashboardScope !== 'demo'
  const checks = useLeadEmailCheck(dashboardScope, canCheck)
  const verdict = params.get('emailVerdict')
  const emailVerdict = showEmail && verdict && Object.prototype.hasOwnProperty.call(verdictLabels, verdict)
    ? verdict as EmailVerdict : undefined
  const requested = params.get('status') || ''
  const status = requested.startsWith('wa_') && !isEnabled('whatsapp') ? '' : requested
  const search = params.get('search') || ''
  const page = mobileLeadId(params.get('page')) ?? 1
  const deferred = useDeferredValue(search.trim())
  const selected = mobileLeadId(params.get('leadId'))
  const listKey = JSON.stringify([dashboardScope, search, page, status, emailVerdict, canCheck])
  const [checked, setChecked] = useState<{ listKey: string; ids: number[] }>({ listKey, ids: [] })
  if (checked.listKey !== listKey) setChecked({ listKey, ids: [] })
  const { rememberScroll, returnToList } = useMobileListScroll(selected)
  const setFilters = (values: Record<string, string | null>) => {
    setParams(mobileSearchParams(values), { replace: true, preventScrollReset: true })
  }
  const result = useInfiniteQuery({
    refetchOnWindowFocus: true,
    queryKey: ['mobile-leads', dashboardScope, deferred, page, status, emailVerdict],
    initialPageParam: page,
    queryFn: ({ pageParam }) =>
      leadsApi.getLeads({ search: deferred || undefined, status, emailVerdict, page: pageParam, limit: 25 }),
    getNextPageParam: nextMobilePage,
    enabled: !selected,
    refetchInterval: (query) => 30_000 * (query.state.data?.pages.length ?? 1),
  })
  const firstPage = result.data?.pages[0]
  const pages = Math.max(1, firstPage?.pages ?? 1)
  useEffect(() => {
    if (selected || !firstPage || page <= pages) return
    if (new URLSearchParams(window.location.search).toString() !== params.toString()) return
    setParams(mobileSearchParams({ page: null }, params), {
      replace: true,
      preventScrollReset: true,
    })
  }, [firstPage, page, pages, params, selected, setParams])

  if (selected)
    return (
      <div className="space-y-3">
        <button
          type="button"
          className={mobileButton}
          onClick={() => returnToList(() => setFilters({ leadId: null }))}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to leads
        </button>
        <MobileLeadPanel key={selected} leadId={selected} />
      </div>
    )
  const rows = loadedMobileRows(
    result.data?.pages.map((response) => response.data) ?? [],
    (lead) => lead.id,
  )
  const total = firstPage?.total ?? rows.length
  const checkIds = rows.filter((lead) => lead.email?.trim() && checked.ids.includes(lead.id)).map((lead) => lead.id)
  const checkDisabled = !online || result.isError || checks.busy || deferred !== search.trim()
  return (
    <div className="space-y-3">
      <label className="relative block">
        <Search
          className="pointer-events-none absolute left-3 top-4 size-4 text-text-muted"
          aria-hidden="true"
        />
        <span className="sr-only">Search leads</span>
        <input
          type="search"
          className={`${mobileInput} min-h-12 rounded-xl pl-9`}
          value={search}
          onChange={(event) => setFilters({ search: event.target.value || null, page: null })}
          placeholder="Search name, email or phone"
        />
      </label>
      <label className="flex items-center justify-between gap-2 text-sm font-medium text-text-secondary">
        Lead status
        <select
          aria-label="Filter lead status"
          className={`${mobileInput} max-w-[70%]`}
          value={status}
          onChange={(event) => setFilters({ status: event.target.value || null, page: null })}
        >
          <option value="">All statuses</option>
          {[
            'new',
            'contacted',
            'replied',
            'engaged',
            'closed',
            'paused',
            'wa_unavailable',
            'wa_undelivered',
          ].filter(value => !value.startsWith('wa_') || isEnabled('whatsapp')).map((value) => (
            <option key={value} value={value}>
              {value.replace(/^wa_/, 'WhatsApp ').replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </label>
      {showEmail && (
        <label className="flex items-center justify-between gap-2 text-sm font-medium text-text-secondary">
          Email check
          <select
            aria-label="Filter by email verification"
            className={`${mobileInput} max-w-[70%]`}
            value={emailVerdict ?? ''}
            onChange={(event) => setFilters({ emailVerdict: event.target.value || null, page: null })}
          >
            <option value="">All email checks</option>
            {Object.entries(verdictLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      )}
      {checks.notice}
      {canCheck && checkIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={mobileButton} disabled={checkDisabled || checkIds.length > 20_000}
            onClick={() => checks.verify(checkIds)}>
            Recheck selected emails · {checkIds.length}
          </button>
          <button type="button" className={mobileButton} onClick={() => setChecked({ listKey, ids: [] })}>
            Clear
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {firstPage && (
          <p className="text-xs font-medium tabular-nums text-text-muted" role="status">
            {total.toLocaleString()} {total === 1 ? 'lead' : 'leads'}{rows.length < total && ` · ${rows.length} loaded`}
          </p>
        )}
        {canManageCampaigns && !emailVerdict && <Link to="/leads?view=desktop" className={mobileButton}>Bulk campaigns</Link>}
        <MobileRefresh
          updatedAt={result.dataUpdatedAt}
          refreshing={result.isFetching}
          stale={result.isRefetchError}
          retry={() => void result.refetch()}
        />
      </div>
      {result.isPending && result.fetchStatus !== 'paused' ? (
        <MobileListSkeleton label="Loading leads" />
      ) : result.fetchStatus === 'paused' && !result.data ? null : result.isLoadingError ? (
        <MobileError message="Could not load leads." retry={() => result.refetch()} />
      ) : (
        <>
          {canManageCampaigns && online && !result.isError && rows.length > 0 && deferred === search.trim() && (
            <LeadQuality
              key={JSON.stringify([dashboardScope, deferred, page, status, emailVerdict])}
              loadedList
              leads={rows}
              onOpen={(lead) => {
                rememberScroll()
                setParams(mobileSearchParams({ leadId: String(lead.id) }))
              }}
            />
          )}
          {rows.length ? (
            <ul
              role="list"
              className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border bg-surface"
            >
              {rows.map((lead) => (
                <li key={lead.id}>
                  <button
                    type="button"
                    onClick={() => {
                      rememberScroll()
                      setParams(mobileSearchParams({ leadId: String(lead.id) }))
                    }}
                    className="flex min-h-20 w-full items-center gap-3 px-4 py-3 text-left focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus active:bg-surface-raised"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">
                        {lead.name || 'Unnamed lead'}
                      </span>
                      <span className="mt-1 block truncate text-xs text-text-secondary">
                        {lead.company ||
                          lead.email ||
                          (lead.mobile && !lead.mobile.startsWith('no-phone:')
                            ? lead.mobile
                            : 'Contact details pending')}
                      </span>
                      <span className="mt-1 block text-xs capitalize text-text-muted">
                        {lead.status.startsWith('wa_') && !isEnabled('whatsapp') ? 'Contact unavailable' : lead.status.replace(/_/g, ' ')}
                        {lead.country ? ` · ${lead.country}` : ''}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                  </button>
                  {showEmail && lead.email?.trim() && (
                    <div className="flex flex-wrap items-center gap-2 px-4 pb-3 text-xs">
                      {canCheck && (
                        <label className="inline-flex min-h-11 items-center pr-1">
                          <input type="checkbox" className="size-4 accent-accent" aria-label={`Select ${lead.name}`}
                            disabled={checkDisabled}
                            checked={checked.ids.includes(lead.id)}
                            onChange={(event) => setChecked({ listKey, ids: event.target.checked
                              ? [...checked.ids, lead.id] : checked.ids.filter((id) => id !== lead.id) })}
                          />
                        </label>
                      )}
                      <EmailCheckBadge lead={lead} />
                      {canCheck && (
                        <button type="button" className="ml-auto min-h-11 font-medium text-accent disabled:opacity-50"
                          disabled={checkDisabled} onClick={() => checks.verify([lead.id])}>
                          {lead.emailVerification ? 'Recheck email' : 'Verify email'}
                        </button>
                      )}
                      {lead.emailVerification?.reasonText && (
                        <span className="w-full text-text-secondary">{lead.emailVerification.reasonText}</span>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center">
              <Users className="mx-auto size-8 text-accent" aria-hidden="true" />
              <h2 className="mt-3 font-medium">
                {deferred || status || emailVerdict ? 'No matching leads' : 'No leads yet'}
              </h2>
              <p className="mt-2 text-sm text-text-muted">
                {deferred || status || emailVerdict
                  ? 'Try another search or change the filters.'
                  : 'New leads will appear here when they come in.'}
              </p>
            </div>
          )}
          <MobileLoadMore
            hasMore={result.hasNextPage}
            busy={result.isFetching}
            loading={result.isFetchingNextPage}
            failed={result.isFetchNextPageError}
            onLoad={() => void result.fetchNextPage({ cancelRefetch: false })}
            onStartOver={page > 1 ? () => setFilters({ page: null }) : undefined}
          />
        </>
      )}
    </div>
  )
}
