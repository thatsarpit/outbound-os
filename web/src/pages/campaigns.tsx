import { useOutreachChannels } from '@/hooks/use-outreach-channels'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import {
  Activity,
  ChartNoAxesColumn,
  ListOrdered,
  Megaphone,
  Pause,
  Play,
  Plus,
  Search,
  Users,
} from 'lucide-react'
import { campaignsApi, type CampaignListResponse } from '@/api/endpoints/campaigns'
import type { Campaign } from '@/api/types'
import { Button, EmptyState, ErrorState, LoadingState } from '@/components/ui'
import { DataTable } from '@/components/ui/data-table'
import { PageHeader } from '@/components/ui/page-header'
import { cn, formatCount, formatRelativeTime } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import {
  CampaignFilters,
  CampaignStatusSummary,
  CampaignHint,
  CampaignOutcomes,
  readCampaignStatus,
  type CampaignFilter,
} from '@/components/campaigns/campaign-list-tools'
import { toast } from '@/stores/toast-store'
import {
  num,
  percent,
  normalizeStatus,
  StatusMark,
  ChannelMark,
  ProgressBar,
} from '@/components/campaigns/campaign-shared'
import { CreateCampaignModal } from '@/components/campaigns/create-campaign-modal'
import { CampaignDetailDrawer } from '@/components/campaigns/campaign-detail-drawer'

const COLUMN_SORT_FIELD: Record<string, string> = {
  name: 'name',
  channel: 'channel',
  status: 'status',
  totalLeads: 'totalLeads',
  sentCount: 'sentCount',
  replyCount: 'replyCount',
  createdAt: 'createdAt',
}

function sortValue(campaign: Campaign, field: string): string | number {
  switch (field) {
    case 'name':
      return (campaign.name || '').toLowerCase()
    case 'channel':
      return campaign.channel || ''
    case 'status':
      return normalizeStatus(campaign.status)
    case 'totalLeads':
      return num(campaign.totalLeads)
    case 'sentCount':
      return num(campaign.sentCount)
    case 'replyCount':
      return num(campaign.replyCount)
    case 'replyRate':
      return percent(num(campaign.replyCount), num(campaign.sentCount))
    default:
      return campaign.createdAt ? Date.parse(campaign.createdAt) || 0 : 0
  }
}

const SequenceDrafts = lazy(() => import('@/pages/sequence-drafts'))

export default function CampaignsPage() {
  const [params] = useSearchParams()
  if (params.get('view') === 'sequences')
    return (
      <Suspense fallback={<p role="status">Loading sequences…</p>}>
        <SequenceDrafts />
      </Suspense>
    )
  return <CampaignList />
}

function CampaignList() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [createOpen, setCreateOpen] = useState(false)
  const [editingDraft, setEditingDraft] = useState<Campaign | null>(null)
  const showCreate = createOpen || params.get('create') === '1'
  const setShowCreate = (open: boolean) => {
    setCreateOpen(open)
    if (!open && params.has('create')) {
      const next = new URLSearchParams(params)
      next.delete('create')
      setParams(next, { replace: true })
    }
  }
  const [page, setPage] = useState(1)
  const canCheckHealth = useAuthStore(
    (s) => s.user?.role === 'admin' && s.hasCapability('page.integrations'),
  )
  const { campaigns: availableChannels, loading: checkingSenders } = useOutreachChannels()
  const canSelectLeads = useAuthStore((s) => s.hasCapability('page.leads'))
  const status = readCampaignStatus(params.get('status'))
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const filtered = status !== 'all' || !!search

  useEffect(() => {
    const value = searchInput.trim()
    if (value === search) return
    const timer = window.setTimeout(() => {
      setPage(1)
      setSearch(value)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [searchInput, search])

  function chooseStatus(value: CampaignFilter) {
    const next = new URLSearchParams(params)
    if (value === 'all') next.delete('status')
    else next.set('status', value)
    setPage(1)
    setParams(next, { replace: true })
  }
  function clearFilters() {
    setSearchInput('')
    setSearch('')
    chooseStatus('all')
  }
  const [localDetailId, setDetailId] = useState<number | null>(null)
  const routedId = Number(params.get('id'))
  const detailId =
    localDetailId || (Number.isSafeInteger(routedId) && routedId > 0 ? routedId : null)
  const closeDetail = () => {
    setDetailId(null)
    if (params.has('id')) {
      const next = new URLSearchParams(params)
      next.delete('id')
      setParams(next, { replace: true })
    }
  }
  const [sort, setSort] = useState<{ by: string; dir: 'asc' | 'desc' }>({
    by: 'createdAt',
    dir: 'desc',
  })

  /* Validate the paginated contract: several pages in this app white-screened on `X.filter is not a
     function` because they trusted the payload shape. Anything that is not a
     list of campaigns is an error rather than an authoritative empty workspace. */
  const {
    data: response,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<CampaignListResponse>({
    queryKey: ['campaigns', page, sort.by, sort.dir, status, search],
    queryFn: async () => {
      const result = await campaignsApi.list({
        page,
        limit: 25,
        status: status === 'all' ? undefined : status,
        search,
        sortBy: sort.by,
        sortOrder: sort.dir,
      })
      if (!result || !Array.isArray(result.campaigns))
        throw new Error('Campaign response was incomplete. Try again.')
      // The offline demo provides a complete list without server-side filters.
      if (filtered && !result.summary && result.total === result.campaigns.length) {
        const matches = result.campaigns.filter(
          (item) =>
            (status === 'all' || normalizeStatus(item.status) === status) &&
            (item.name ?? '').toLowerCase().includes(search.toLowerCase()),
        )
        return { ...result, campaigns: matches, total: matches.length }
      }
      return result
    },
    refetchInterval: 15_000,
  })
  const campaigns = useMemo(() => response?.campaigns ?? [], [response])
  const summary = response?.summary
  const pages = response?.pages
  useEffect(() => {
    if (pages !== undefined) setPage((value) => Math.min(value, Math.max(1, pages)))
  }, [pages])
  const detailResult = useQuery({
    queryKey: ['campaign-detail', detailId],
    queryFn: async () => {
      const result = await campaignsApi.get(detailId!)
      if (!result?.id) throw new Error('Campaign could not be loaded.')
      return result
    },
    enabled: detailId !== null,
    refetchInterval: 15_000,
  })

  const resultCount = summary ? (response?.total ?? campaigns.length) : campaigns.length
  const pageOnly = !summary && (pages ?? 1) > 1
  const totalLeads =
    summary?.totalLeads ?? campaigns.reduce((sum, campaign) => sum + num(campaign.totalLeads), 0)
  const totalSent =
    summary?.sentCount ?? campaigns.reduce((sum, campaign) => sum + num(campaign.sentCount), 0)
  const totalReplies =
    summary?.replyCount ?? campaigns.reduce((sum, campaign) => sum + num(campaign.replyCount), 0)
  const totalFailed =
    summary?.failedCount ?? campaigns.reduce((sum, campaign) => sum + num(campaign.failedCount), 0)

  const sortedCampaigns = useMemo(() => {
    const direction = sort.dir === 'asc' ? 1 : -1
    return [...campaigns].sort((a, b) => {
      const av = sortValue(a, sort.by)
      const bv = sortValue(b, sort.by)
      if (av === bv) return 0
      return (av < bv ? -1 : 1) * direction
    })
  }, [campaigns, sort])

  // Optimistic patch helper: flip a campaign's status in the cache so the
  // start/pause button reflects the new state instantly. Roll back on error.
  type CampaignSnapshot = { entries: Array<[QueryKey, unknown]> }
  const optimisticCampaignStatus = async (
    id: number,
    nextStatus: Campaign['status'],
  ): Promise<CampaignSnapshot> => {
    await queryClient.cancelQueries({ queryKey: ['campaigns'] })
    const entries = queryClient.getQueriesData({ queryKey: ['campaigns'] }) as Array<
      [QueryKey, unknown]
    >
    queryClient.setQueriesData({ queryKey: ['campaigns'] }, (old: unknown) =>
      Array.isArray(old)
        ? old.map((c: Campaign) => (c.id === id ? { ...c, status: nextStatus } : c))
        : old && typeof old === 'object' && 'campaigns' in old
          ? {
              ...old,
              campaigns: (old as CampaignListResponse).campaigns.map((c) =>
                c.id === id ? { ...c, status: nextStatus } : c,
              ),
            }
          : old,
    )
    return { entries }
  }
  const rollbackCampaignStatus = (snapshot: CampaignSnapshot) => {
    for (const [key, val] of snapshot.entries) queryClient.setQueryData(key, val)
  }

  const invalidateCampaignQueries = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
      queryClient.invalidateQueries({ queryKey: ['campaign-detail'] }),
    ])

  const pauseMutation = useMutation({
    mutationFn: (id: number) => campaignsApi.pause(id),
    onMutate: (id) => optimisticCampaignStatus(id, 'paused'),
    onSuccess: () => toast.success('Campaign paused'),
    onError: (error: Error, _id, ctx) => {
      if (ctx) rollbackCampaignStatus(ctx)
      toast.error(`Failed to pause: ${error.message}`)
    },
    onSettled: invalidateCampaignQueries,
  })

  const populateMutation = useMutation({
    mutationFn: (id: number) => campaignsApi.populate(id),
    onSuccess: () => {
      void invalidateCampaignQueries()
      toast.success('Leads populated')
    },
    onError: (error: Error) => toast.error(`Failed to populate: ${error.message}`),
  })

  const detailCampaign = detailId
    ? (detailResult.data ?? campaigns.find((campaign) => campaign.id === detailId) ?? null)
    : null

  const handleSort = (field: string) => {
    setPage(1)
    setSort((current) =>
      current.by === field
        ? { by: field, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { by: field, dir: field === 'name' || field === 'channel' ? 'asc' : 'desc' },
    )
  }

  const rowActions = (campaign: Campaign, compact = false) => {
    const status = normalizeStatus(campaign.status)
    return (
      <div
        className="flex flex-wrap items-center justify-end gap-0.5"
        onClick={(event) => event.stopPropagation()}
      >
        {status === 'draft' && !campaign.waTemplateConfig && (
          <Button
            variant="ghost"
            size="sm"
            pending={populateMutation.isPending && populateMutation.variables === campaign.id}
            aria-label={`Populate leads for ${campaign.name}`}
            title="Populate leads"
            onClick={() => populateMutation.mutate(campaign.id)}
          >
            <Users aria-hidden="true" className="h-3.5 w-3.5" />
            {compact && 'Populate leads'}
          </Button>
        )}
        {(status === 'draft' || status === 'paused') && (
          <Button
            variant="ghost"
            size="sm"
            id={`review-campaign-${campaign.id}-${compact ? 'card' : 'table'}`}
            aria-label={`Review launch for ${campaign.name}`}
            title="Review launch"
            onClick={() => setDetailId(campaign.id)}
          >
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            {compact && 'Review launch'}
          </Button>
        )}
        {status === 'running' && (
          <Button
            variant="ghost"
            size="sm"
            pending={pauseMutation.isPending && pauseMutation.variables === campaign.id}
            aria-label={`Pause ${campaign.name}`}
            title="Pause campaign"
            onClick={() => pauseMutation.mutate(campaign.id)}
          >
            <Pause aria-hidden="true" className="h-3.5 w-3.5" />
            {compact && 'Pause'}
          </Button>
        )}
        {(status === 'completed' || status === 'running' || status === 'scheduled') && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Open results for ${campaign.name}`}
            title="Campaign details and analytics"
            onClick={() => setDetailId(campaign.id)}
          >
            <ChartNoAxesColumn className="size-4" aria-hidden="true" />
            {compact && 'Details and analytics'}
          </Button>
        )}
      </div>
    )
  }

  const columns: ColumnDef<Campaign>[] = [
    {
      accessorKey: 'name',
      header: 'Campaign',
      cell: ({ row }) => (
        <div className="min-w-0 space-y-1">
          <p
            className="max-w-60 truncate text-[13px] font-medium text-text-primary"
            title={row.original.name}
          >
            {row.original.name}
          </p>
          <CampaignHint campaign={row.original} />
        </div>
      ),
      size: 240,
    },
    {
      accessorKey: 'channel',
      header: 'Channel',
      cell: ({ row }) => <ChannelMark channel={row.original.channel} />,
      size: 140,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusMark status={row.original.status} />,
      size: 118,
    },
    {
      accessorKey: 'totalLeads',
      header: 'Audience',
      cell: ({ row }) => (
        <span className="text-[13px] tabular-nums text-text-secondary">
          {formatCount(num(row.original.totalLeads))}
        </span>
      ),
      size: 100,
    },
    {
      accessorKey: 'sentCount',
      header: 'Accepted',
      cell: ({ row }) => {
        const sent = num(row.original.sentCount)
        const total = num(row.original.totalLeads)
        return (
          <div className="min-w-0 max-w-[84px]">
            <span className="text-[13px] tabular-nums text-text-primary">{formatCount(sent)}</span>
            <ProgressBar className="mt-1" value={percent(sent, total)} />
          </div>
        )
      },
      size: 110,
    },
    {
      accessorKey: 'replyCount',
      header: 'Replies',
      cell: ({ row }) => (
        <span className="text-[13px] tabular-nums text-text-secondary">
          {formatCount(num(row.original.replyCount))}
        </span>
      ),
      size: 95,
    },
    {
      id: 'replyRate',
      header: 'Reply rate',
      cell: ({ row }) => {
        const sent = num(row.original.sentCount)
        return (
          <span
            className={cn(
              'text-[13px] tabular-nums',
              sent > 0 ? 'text-text-primary' : 'text-text-muted',
            )}
          >
            {sent > 0 ? `${percent(num(row.original.replyCount), sent).toFixed(1)}%` : '—'}
          </span>
        )
      },
      size: 105,
    },
    {
      accessorKey: 'createdAt',
      header: 'Created',
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-[13px] tabular-nums text-text-muted">
          {row.original.createdAt ? formatRelativeTime(row.original.createdAt) : '—'}
        </span>
      ),
      size: 110,
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => rowActions(row.original),
      size: 92,
    },
  ]

  const table = useReactTable({
    data: sortedCampaigns,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  const newCampaignButton = !checkingSenders && !availableChannels.length ? (
    <Button asChild><Link to="/settings/channels">Connect a sender</Link></Button>
  ) : (
    <Button disabled={checkingSenders} onClick={() => setShowCreate(true)} leftIcon={<Plus className="h-4 w-4" />}>
      New campaign
    </Button>
  )

  return (
    <div className="animate-fade-in space-y-3 sm:space-y-4">
      <PageHeader
        title="Campaigns"
        description="Open a campaign for launch checks and analytics."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to="/campaigns?view=sequences">
                <ListOrdered className="size-4" aria-hidden="true" />
                Sequences
              </Link>
            </Button>
            {newCampaignButton}
          </>
        }
      />
      <CampaignFilters
        status={status}
        search={searchInput}
        onStatus={chooseStatus}
        onSearch={setSearchInput}
      />
      {isLoading ? (
        <>
          <LoadingState
            variant="page"
            cards={4}
            className="lg:grid-cols-4"
            label="Loading campaigns"
          />
          <LoadingState variant="table" rows={6} />
        </>
      ) : isError ? (
        <ErrorState
          title="Couldn't load campaigns"
          description={error instanceof Error ? error.message : undefined}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
              <div className="flex flex-wrap items-center gap-2">
                <span role="status" className="font-medium text-text-primary">
                  {formatCount(resultCount)} {filtered ? 'matching ' : ''}
                  {resultCount === 1 ? 'campaign' : 'campaigns'}
                  {pageOnly ? ' on this page' : ''}
                </span>
                {status === 'all' && campaigns.length > 0 && (
                  <CampaignStatusSummary counts={summary?.byStatus} campaigns={campaigns} />
                )}
                {filtered && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="underline underline-offset-2"
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {canCheckHealth && (
                  <Link
                    to="/integrations/health"
                    className="inline-flex items-center gap-1.5 hover:text-text-primary hover:underline"
                  >
                    <Activity className="size-3.5" aria-hidden="true" />
                    Channel health
                  </Link>
                )}
                {canSelectLeads && availableChannels.includes('whatsapp') && (
                  <Link
                    to="/leads"
                    className="inline-flex items-center gap-1.5 hover:text-text-primary hover:underline"
                  >
                    <Users className="size-3.5" aria-hidden="true" />
                    Select leads for WhatsApp
                  </Link>
                )}
              </div>
            </div>
            {campaigns.length > 0 && (
              <CampaignOutcomes
                audience={totalLeads}
                accepted={totalSent}
                replies={totalReplies}
                failed={totalFailed}
              />
            )}
          </div>

          {campaigns.length === 0 && filtered ? (
            <EmptyState
              icon={Search}
              title="No matching campaigns"
              tone="filtered"
              description="Try another name or choose a different status."
              action={
                <Button variant="secondary" onClick={clearFilters}>
                  Show all campaigns
                </Button>
              }
            />
          ) : campaigns.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="Create your first campaign"
              description={availableChannels.length ? "Choose your audience, write your message, and review before launching." : "Connect a sender to reach your first audience."}
              action={newCampaignButton}
            />
          ) : (
            <>
              {/* Compact rows below md — a table cannot hold nine columns on a
                  phone without becoming a horizontal scroll nobody uses. */}
              <div className="overflow-hidden rounded-lg border border-border bg-surface md:hidden">
                {sortedCampaigns.map((campaign) => {
                  const sent = num(campaign.sentCount)
                  const total = num(campaign.totalLeads)
                  return (
                    <div
                      key={campaign.id}
                      className="border-b border-border-subtle last:border-b-0"
                    >
                      <button
                        type="button"
                        onClick={() => setDetailId(campaign.id)}
                        className="flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-surface-raised"
                      >
                        <span className="flex w-full items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-text-primary">
                            {campaign.name}
                          </span>
                          <StatusMark status={campaign.status} className="shrink-0 text-[11px]" />
                        </span>
                        <CampaignHint campaign={campaign} />
                        <span className="flex w-full flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-text-secondary">
                          <ChannelMark channel={campaign.channel} className="text-xs" />
                          <span>
                            {formatCount(sent)} of {formatCount(total)} accepted
                          </span>
                        </span>
                        <span className="w-full">
                          <ProgressBar value={percent(sent, total)} />
                        </span>
                        <span className="text-xs tabular-nums text-text-secondary">
                          {formatCount(num(campaign.replyCount))} replies
                          {sent > 0 &&
                            ' · ' +
                              percent(num(campaign.replyCount), sent).toFixed(1) +
                              '% reply rate'}
                        </span>
                      </button>
                      <div className="px-4 pb-2">{rowActions(campaign, true)}</div>
                    </div>
                  )
                })}
              </div>

              <div className="hidden md:block">
                <DataTable
                  table={table}
                  minWidth={1020}
                  onRowClick={(campaign) => setDetailId(campaign.id)}
                  sortFieldFor={(columnId) => COLUMN_SORT_FIELD[columnId]}
                  activeSort={sort}
                  onSort={handleSort}
                />
              </div>
            </>
          )}
        </>
      )}

      {(response?.pages ?? 1) > 1 && (
        <nav
          aria-label="Campaign pages"
          className="flex items-center justify-between gap-3 text-sm"
        >
          <Button
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            Previous
          </Button>
          <span className="text-text-muted">
            Page {page} of {response?.pages} · {formatCount(response?.total ?? 0)} campaigns
          </span>
          <Button
            variant="secondary"
            disabled={page >= (response?.pages ?? 1)}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </Button>
        </nav>
      )}

      {showCreate && (
        <CreateCampaignModal
          onClose={() => setShowCreate(false)}
          onCreated={(id) => setDetailId(id)}
        />
      )}
      {editingDraft && (
        <CreateCampaignModal
          draft={editingDraft}
          onClose={() => setEditingDraft(null)}
          onCreated={setDetailId}
        />
      )}
      {detailId && detailResult.isError && (
        <ErrorState
          title="Could not open this campaign"
          description="Retry or close this campaign link."
          onRetry={() => void detailResult.refetch()}
        />
      )}
      {detailCampaign && !editingDraft && !showCreate && (
        <CampaignDetailDrawer
          key={detailCampaign.id}
          campaign={detailCampaign}
          onClose={closeDetail}
          onEdit={() => setEditingDraft(detailCampaign)}
        />
      )}
    </div>
  )
}
