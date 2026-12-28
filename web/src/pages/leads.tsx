import { useOutreachChannels } from '@/hooks/use-outreach-channels'
import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  useReactTable,
  getCoreRowModel,
  type ColumnDef,
  type VisibilityState,
} from '@tanstack/react-table'
import { DataTable } from '@/components/ui/data-table'
import { EmailCheckBadge, useLeadEmailCheck } from '@/components/leads/lead-email-check'
import { verdictLabels, verificationSelection, type EmailVerdict } from '@/lib/lead-verification'
import { LeadQuality } from '@/components/leads/lead-quality'
import { LeadDetailDrawer } from '@/components/leads/lead-detail-drawer'
import { WhatsAppCampaignComposer } from '@/components/campaigns/whatsapp-campaign-composer'
import type { WhatsAppCampaignAudience } from '@/api/endpoints/campaigns'
import {
  loadViews,
  saveViews,
  sameFilters,
  viewFiltersFrom,
  type SavedView,
} from '@/lib/saved-views'
import { leadsApi, type BulkLeadSelection, type LeadFilters } from '@/api/endpoints/leads'
import type { Lead } from '@/api/types'
import { AiOutreachButton } from '@/components/leads/ai-outreach-button'
import { BulkLeadEditor } from '@/components/leads/bulk-lead-editor'
import { downloadLeadsCsv } from '@/lib/download-leads-csv'
import { toast } from '@/stores/toast-store'
import {
  EmptyState,
  SkeletonTable,
  Button,
  Badge,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
  leadStatusVariant,
  leadTierVariant,
} from '@/components/ui'
import {
  getLeadAutomationAction,
  invalidateLeadSurfaceQueries,
} from '@/lib/lead-automation'
import { cn, formatRelativeTime } from '@/lib/utils'
import {
  Search,
  ChevronLeft,
  ChevronRight,
  Filter,
  Plus,
  Bookmark,
  Columns3,
  X,
  Loader2,
  Eye,
  Trash2,
  MoreHorizontal,
  Pause,
  Play,
  MessageSquare,
  MailCheck,
} from 'lucide-react'
import { useAuthStore } from '@/stores/auth-store'
import { useOnlineStatus } from '@/hooks/use-online-status'
import { ErrorState } from '@/components/ui/error-state'
import { useShortcuts } from '@/hooks/use-shortcuts'

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'replied', label: 'Replied' },
  { value: 'engaged', label: 'Engaged' },
  { value: 'closed', label: 'Closed' },
  { value: 'paused', label: 'Paused' },
  { value: 'wa_unavailable', label: 'WA Unavailable' },
]

/* Free-form source and tag values need readable labels in the table and filters. */
const humanise = (value: string) =>
  value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

const TAG_LABELS: Record<string, string> = {
  local_import: 'Local import',
  whatsapp_opt_in_attested: 'WhatsApp opt-in attested',
}

const tagLabel = (tag: string) => TAG_LABELS[tag] ?? humanise(tag)

const SOURCE_LABELS: Record<string, string> = {
  csv_import: 'CSV import',
  local_import: 'Local import',
  manual: 'Manual',
  website: 'Website',
  whatsapp_inbound: 'WhatsApp (inbound)',
  email_inbound: 'Email (inbound)',
  imessage_inbound: 'iMessage (inbound)',
  telegram_inbound: 'Telegram (inbound)',
}

const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? humanise(source)

const SORT_OPTIONS = [
  { value: 'createdAt', label: 'Date Created' },
  { value: 'updatedAt', label: 'Last Updated' },
  { value: 'name', label: 'Name' },
  { value: 'score', label: 'Score' },
  { value: 'lastMessageAt', label: 'Last Message' },
]

// Table column id → server sort field. Only columns the backend can sort by
// (mirrors SORT_OPTIONS) get clickable headers with direction arrows.
const COLUMN_SORT_FIELD: Record<string, string> = {
  name: 'name',
  score: 'score',
  createdAt: 'createdAt',
}

const LEADS_COLUMNS_KEY = 'outboundos_leads_columns'
const filterSelectClass =
  'w-full rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm text-text-secondary focus:border-accent focus:outline-none'

type LeadSelection = { filterKey: string; all: boolean; ids: Set<number> }

function emptySelection(filterKey: string): LeadSelection {
  return { filterKey, all: false, ids: new Set() }
}

function leadStatusDot(status: string): string {
  switch (status) {
    case 'replied':
    case 'engaged':
      return 'bg-success'
    case 'closed':
      return 'bg-accent'
    case 'contacted':
      return 'bg-info'
    case 'paused':
      return 'bg-warning'
    case 'wa_unavailable':
      return 'bg-danger'
    default:
      return 'bg-text-muted'
  }
}

export default function LeadsPage() {
  const queryClient = useQueryClient()
  const { user, dashboardScope } = useAuthStore()
  const online = useOnlineStatus()
  const canEdit = Boolean(user && user.role !== 'viewer' && online)
  const canManage = Boolean(user && ['admin', 'manager'].includes(user.role) && online)
  const [searchParams, setSearchParams] = useSearchParams()
  const { campaigns, isEnabled } = useOutreachChannels()
  const [requestedFilters, setFilters] = useState<LeadFilters>({
    page: 1,
    limit: 25,
    status: searchParams.get('status') ?? '',
    leadSource: searchParams.get('leadSource') ?? undefined,
    tags: '',
    search: '',
    sortBy: 'createdAt',
    sortDir: 'desc',
  })
  const showWhatsApp = isEnabled('whatsapp')
  const showEmail = isEnabled('email')
  const allowChecks = showEmail && user?.role === 'admin' && dashboardScope !== 'demo'
  const canVerify = allowChecks && online
  const checks = useLeadEmailCheck(dashboardScope, allowChecks)
  const filters = useMemo(() => ({
    ...requestedFilters,
    emailVerdict: showEmail ? requestedFilters.emailVerdict : undefined,
    ...(!showWhatsApp && {
      status: requestedFilters.status === 'wa_unavailable' ? '' : requestedFilters.status,
      tags: requestedFilters.tags === 'whatsapp_opt_in_attested' ? '' : requestedFilters.tags,
      whatsappAvailability: undefined,
      whatsappConsent: undefined,
    }),
  }), [requestedFilters, showWhatsApp, showEmail])
  /* Saved views: named filter presets. Operators repeat the same few filter
     combinations daily; rebuilding them by hand each time is the tax this
     removes. */
  const [views, setViews] = useState<SavedView[]>(() => loadViews(dashboardScope))
  useEffect(() => setViews(loadViews(dashboardScope)), [dashboardScope])
  const [savingView, setSavingView] = useState(false)
  const [newViewName, setNewViewName] = useState('')

  const activeView = views.find((v) => sameFilters(v.filters, viewFiltersFrom(filters))) ?? null

  const persistViews = (next: SavedView[]) => {
    setViews(next)
    saveViews(next, dashboardScope)
  }

  const applyView = (view: SavedView) => {
    // Reset to page 1 — the saved page number would be meaningless against a
    // different result set.
    setFilters({ ...view.filters, page: 1 })
    setSearchInput(view.filters.search ?? '')
  }

  const commitNewView = () => {
    const name = newViewName.trim()
    if (!name) return
    persistViews([
      ...views.filter((v) => v.name !== name),
      { id: `${Date.now()}`, name, filters: viewFiltersFrom(filters) },
    ])
    setNewViewName('')
    setSavingView(false)
  }

  const [searchInput, setSearchInput] = useState('')
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null)

  /* Deep link: /leads?leadId=42 opens that lead directly. The Activity feed and
     the inbox's lead-context panel both link here, and the target is often not
     in the current filtered page — so it is fetched by id rather than looked up
     in the loaded rows. */
  // Follow ?status= (the Overview pipeline links here) — but only when that
  // value changes. Opening a lead adds ?leadId=, and reacting to every
  // search-param change reset a status picked in the filter bar.
  const routedStatus = searchParams.get('status')
  useEffect(() => {
    if (routedStatus === null) return
    setFilters((current) =>
      current.status === routedStatus ? current : { ...current, status: routedStatus, page: 1 },
    )
  }, [routedStatus])
  const routedLeadId = Number(searchParams.get('leadId')) || null

  const { data: routedLead } = useQuery({
    queryKey: ['lead', routedLeadId],
    queryFn: () => leadsApi.getLead(routedLeadId as number),
    enabled: routedLeadId !== null && selectedLead?.id !== routedLeadId,
  })

  useEffect(() => {
    if (routedLead && routedLead.id !== selectedLead?.id) setSelectedLead(routedLead)
    // Only reacts to a newly resolved routed lead; selectedLead is read, not tracked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routedLead])

  const closeLeadDetail = () => {
    setSelectedLead(null)
    if (routedLeadId !== null) {
      const next = new URLSearchParams(searchParams)
      next.delete('leadId')
      setSearchParams(next, { replace: true })
    }
  }
  const [showFilters, setShowFilters] = useState(() => searchParams.has('leadSource'))
  const [showTagFilter, setShowTagFilter] = useState(false)
  const [deleteConfirmLead, setDeleteConfirmLead] = useState<Lead | null>(null)
  const [campaignAudience, setCampaignAudience] = useState<WhatsAppCampaignAudience | null>(null)
  const [bulkEdit, setBulkEdit] = useState<{ selection: BulkLeadSelection; count: number } | null>(null)

  const pooledFilters = useMemo(
    () => ({
      ...filters,
      ...(searchParams.get('hasQueuedMessages') === 'true' ? { hasQueuedMessages: true } : {}),
    }),
    [filters, searchParams],
  )

  const { data: tagData } = useQuery({
    queryKey: ['lead-tags', dashboardScope],
    queryFn: () => leadsApi.getTags(),
    staleTime: 300_000,
    enabled: showFilters && (showTagFilter || Boolean(filters.tags)),
  })

  const { data: sourceData, isError: sourceError } = useQuery({
    queryKey: ['lead-sources', dashboardScope],
    queryFn: () => leadsApi.getSources(),
    staleTime: 60_000,
    enabled: showFilters,
  })
  const sourceSections = [
    { label: 'IndiaMART', options: sourceData?.indiaMart ?? [] },
    { label: 'Main sources', options: sourceData?.general ?? [] },
    { label: 'Other sources', options: sourceData?.other ?? [] },
  ].map(section => ({
    ...section,
    options: section.options.filter(item => {
      const channel = /^source:(email|whatsapp|telegram|imessage)_inbound$/.exec(item.value)?.[1]
      return !channel || isEnabled(channel)
    }),
  }))
  const selectedSource = filters.leadSource ?? (filters.source ? `source:${filters.source}` : '')
  const routedSource = searchParams.get('leadSource')
  useEffect(() => {
    if (!routedSource) return
    setFilters((current) => ({ ...current, source: undefined, leadSource: routedSource, page: 1 }))
    setShowFilters(true)
  }, [routedSource])

  const { data: countryData } = useQuery({
    queryKey: ['lead-countries'],
    queryFn: () => leadsApi.getCountries(),
    staleTime: 300_000,
    enabled: showFilters,
  })

  const audienceFilters = { ...pooledFilters }
  delete audienceFilters.page
  delete audienceFilters.limit
  const selectionFilters = { ...audienceFilters }
  delete selectionFilters.sortBy
  delete selectionFilters.sortDir
  delete selectionFilters.sortOrder
  const {
    data,
    isLoading,
    error: leadsError,
    refetch: refetchLeads,
    isPlaceholderData,
  } = useQuery({
    queryKey: ['leads', dashboardScope, pooledFilters],
    queryFn: () => leadsApi.getLeads(pooledFilters),
    placeholderData: (prev, query) => query?.queryKey[1] === dashboardScope ? prev : undefined,
  })

  // A recheck can remove a lead from a filtered page while it is selected.
  // Do not export or modify addresses that are no longer shown there.
  const filterKey = JSON.stringify([
    dashboardScope,
    Object.entries(selectionFilters).sort(([a], [b]) => a.localeCompare(b)),
    filters.emailVerdict && data?.data.map((lead) => lead.id),
  ])
  const [selection, setSelection] = useState(() => emptySelection(filterKey))
  if (selection.filterKey !== filterKey) setSelection(emptySelection(filterKey))

  const deleteLeadMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (lead: Lead) => {
      if (!canManage) throw new Error('A manager must be online to delete leads.')
      return leadsApi.deleteLead(lead.id)
    },
    onSuccess: (_, lead) => {
      invalidateLeadSurfaceQueries(queryClient)
      toast.success('Lead deleted')
      setDeleteConfirmLead(null)
      if (selectedLead?.id === lead.id) setSelectedLead(null)
    },
    onError: (e: Error) => toast.error(`Delete failed: ${e.message}`),
  })

  const leadAutomationMutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ leadId, paused }: { leadId: number; paused: boolean }) => {
      if (!canEdit) throw new Error('Reconnect with a sales account to change automation.')
      return leadsApi.setOutreachPaused(leadId, paused)
    },
    onSuccess: (updatedLead, variables) => {
      setSelectedLead((current) =>
        updatedLead && current?.id === updatedLead.id ? updatedLead : current,
      )
      if (variables.paused) {
        toast.warning('Lead automation paused')
      } else {
        toast.success('Lead automation resumed')
      }
    },
    onError: (error: Error, variables) => {
      const verb = variables.paused ? 'pause' : 'resume'
      toast.error(`Failed to ${verb} lead: ${error.message}`)
    },
    onSettled: () => invalidateLeadSurfaceQueries(queryClient),
  })

  const leads = data?.data ?? []
  const total = data?.total || 0
  const pages = data?.pages || 1
  const canSelect = canManage && !isPlaceholderData && !leadsError
  const exportMutation = useMutation({
    mutationFn: downloadLeadsCsv,
    retry: false,
    onError: (error: Error) => toast.error(error.message),
  })
  const selectedCount = selection.all ? Math.max(0, total - selection.ids.size) : selection.ids.size
  const selectedEmailIds = verificationSelection(selection, leads, total)
  const rowIsSelected = (id: number) => selection.all !== selection.ids.has(id)
  const pageSelectedCount = leads.filter((lead) => rowIsSelected(lead.id)).length
  const pageIsSelected = leads.length > 0 && pageSelectedCount === leads.length
  const hasActiveFilters = Boolean(
    filters.status ||
    filters.outreachHistory ||
    filters.emailVerdict ||
    filters.country ||
    filters.whatsappAvailability ||
    filters.whatsappConsent ||
    filters.search ||
    filters.tier ||
    filters.source ||
    filters.leadSource ||
    filters.tags ||
    filters.assignedToId,
  )

  const toggleSelect = (id: number) => {
    if (!canSelect) return
    setSelection((current) => {
      const ids = new Set(current.ids)
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      return { ...current, ids }
    })
  }

  const selectPage = (checked: boolean) => {
    if (!canSelect) return
    setSelection((current) => {
      const ids = new Set(current.ids)
      for (const lead of leads) {
        if (checked !== current.all) ids.add(lead.id)
        else ids.delete(lead.id)
      }
      return { ...current, ids }
    })
  }

  const clearFilters = () => {
    setFilters((f) => ({
      ...f,
      status: '',
      outreachHistory: undefined,
      emailVerdict: undefined,
      country: undefined,
      whatsappAvailability: undefined,
      whatsappConsent: undefined,
      search: '',
      tier: '',
      source: '',
      leadSource: undefined,
      tags: '',
      assignedToId: undefined,
      page: 1,
    }))
    setSearchInput('')
  }

  const toggleLeadAutomation = (lead: Lead) => {
    if (!canEdit) return
    const action = getLeadAutomationAction(lead.status)
    leadAutomationMutation.mutate({ leadId: lead.id, paused: !action.isPaused })
  }

  // j / k step through leads while the detail drawer is open (only active when a
  // lead is selected, so it never interferes with the rest of the page).
  const stepLead = (delta: number) => {
    if (!selectedLead) return false
    const idx = leads.findIndex((l: Lead) => l.id === selectedLead.id)
    const nextIdx = idx + delta
    if (idx < 0 || nextIdx < 0 || nextIdx >= leads.length) return false
    setSelectedLead(leads[nextIdx])
  }
  useShortcuts(
    {
      j: () => stepLead(1),
      k: () => stepLead(-1),
    },
    !!selectedLead,
    '[data-lead-drawer]',
  )

  // Click a sortable column header: toggle direction if already active,
  // otherwise switch to that field ascending.
  const handleSort = (field: string) => {
    setFilters((f) =>
      f.sortBy === field
        ? { ...f, sortDir: f.sortDir === 'asc' ? 'desc' : 'asc' }
        : { ...f, sortBy: field, sortDir: 'asc', page: 1 },
    )
  }

  const columns: ColumnDef<Lead>[] = [
    {
      id: 'select',
      header: () => (
        <input
          type="checkbox"
          aria-label="Select all leads on this page"
          checked={pageIsSelected}
          disabled={!canSelect || leads.length === 0}
          ref={(node) => { if (node) node.indeterminate = pageSelectedCount > 0 && !pageIsSelected }}
          onChange={(e) => selectPage(e.target.checked)}
          className="rounded border-border accent-accent"
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          aria-label={`Select ${row.original.name}`}
          checked={rowIsSelected(row.original.id)}
          disabled={!canSelect}
          onChange={() => toggleSelect(row.original.id)}
          onClick={(e) => e.stopPropagation()}
          className="rounded border-border accent-accent"
        />
      ),
      size: 40,
    },
    {
      accessorKey: 'name',
      header: 'Lead',
      cell: ({ row }) => {
        const lead = row.original
        return (
          <div className="min-w-[180px]">
            <button
              onClick={() => setSelectedLead(lead)}
              className="text-text-primary font-medium hover:text-accent transition-colors text-left"
            >
              {lead.name}
            </button>
            <p className="text-text-muted text-xs mt-0.5 truncate max-w-[200px]">
              {lead.company || (lead.mobile && !lead.mobile.startsWith('no-phone:') ? lead.mobile : lead.email || 'No phone number')}
            </p>
          </div>
        )
      },
    },
    {
      accessorKey: 'status',
      header: 'Status',
      /* Status and tier used to be two filled badges on every row. Stacked down
         a long table that reads as a wall of colour and drowns the data. Both
         are now a coloured dot plus a label: the same information, carried by
         a mark small enough to scan past. */
      cell: ({ getValue }) => {
        const status = getValue() as string
        return (
          <span className="inline-flex items-center gap-1.5 text-[13px] capitalize text-text-secondary">
            <span
              className={cn('h-1.5 w-1.5 shrink-0 rounded-full', leadStatusDot(status))}
              aria-hidden="true"
            />
            {status.replace(/_/g, ' ')}
          </span>
        )
      },
      size: 130,
    },
    {
      id: 'emailVerification',
      header: 'Email check',
      cell: ({ row }) => <EmailCheckBadge lead={row.original} />,
      size: 150,
    },
    {
      accessorKey: 'leadTier',
      header: 'Tier',
      cell: ({ getValue }) => {
        const tier = getValue() as string | null
        if (!tier) return <span className="text-sm text-text-muted">&mdash;</span>
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 text-[13px] font-medium',
              tier === 'HOT' ? 'text-hot' : tier === 'WARM' ? 'text-warm' : 'text-cold',
            )}
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
            {tier.charAt(0) + tier.slice(1).toLowerCase()}
          </span>
        )
      },
      size: 90,
    },
    {
      accessorKey: 'score',
      header: 'Score',
      cell: ({ getValue }) => {
        const score = getValue() as number | null
        return (
          <div className="flex items-center gap-2" title="Score out of 100 from profile, replies and recent activity. Open this lead for details.">
            <div className="w-12 h-1.5 rounded-full bg-surface-raised overflow-hidden">
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{ width: `${Math.min(100, score || 0)}%` }}
              />
            </div>
            <span className="text-text-secondary text-sm">{score ?? '—'}</span>
          </div>
        )
      },
      size: 120,
    },
    {
      accessorKey: 'source',
      header: 'Source',
      cell: ({ getValue, row }) => (
        <div className="text-text-secondary text-sm">
          <span>{getValue() ? sourceLabel(getValue() as string) : '—'}</span>
          {row.original.websiteLeadLabel && (
            <span className="mt-1 block text-xs font-medium text-text-primary">
              {row.original.websiteLeadLabel}{row.original.websiteSourceName && ` · ${row.original.websiteSourceName}`}
            </span>
          )}
          {row.original.originSupplier && (
            <span className="mt-1 block text-xs font-medium text-text-primary">
              {row.original.originSupplier.name}
            </span>
          )}
        </div>
      ),
      size: 100,
    },
    {
      accessorKey: 'product',
      header: 'Product',
      cell: ({ getValue }) => (
        <span className="text-text-secondary text-sm truncate max-w-[150px] block">
          {(getValue() as string) || '—'}
        </span>
      ),
      size: 150,
    },
    {
      accessorKey: 'createdAt',
      header: 'Created',
      cell: ({ getValue }) => (
        <span className="text-text-muted text-sm whitespace-nowrap">
          {formatRelativeTime(getValue() as string)}
        </span>
      ),
      size: 100,
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => {
        const lead = row.original
        const action = getLeadAutomationAction(lead.status)
        const pending =
          leadAutomationMutation.isPending && leadAutomationMutation.variables?.leadId === lead.id

        return (
          <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            {canEdit && (
              <AiOutreachButton
                iconOnly
                leadId={lead.id}
                leadName={lead.name}
                leadMobile={lead.mobile}
                leadEmail={lead.email}
                variant="ghost"
                size="sm"
              />
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
                  aria-label="Lead actions"
                >
                  {pending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <MoreHorizontal className="h-4 w-4" />
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setSelectedLead(lead)}>
                  <Eye className="h-4 w-4" />
                  View details
                </DropdownMenuItem>
                {canVerify && lead.email?.trim() && (
                  <DropdownMenuItem
                    disabled={!canSelect || checks.busy}
                    onClick={() => checks.verify([lead.id])}
                  >
                    <MailCheck className="h-4 w-4" />
                    {lead.emailVerification ? 'Recheck email' : 'Verify email'}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={() => toggleLeadAutomation(lead)}
                  disabled={!canEdit || pending}
                >
                  {action.isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  {action.label}
                </DropdownMenuItem>
                <DropdownMenuItem
                  destructive
                  disabled={!canManage}
                  onClick={() => setDeleteConfirmLead(lead)}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )
      },
      size: 96,
    },
  ]

  /* Column visibility. Persisted per browser: which columns matter differs by
     role and by what someone is doing that day, and re-hiding them on every
     visit makes the control not worth using. */
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() => {
    try {
      const stored = localStorage.getItem(LEADS_COLUMNS_KEY)
      return stored ? (JSON.parse(stored) as VisibilityState) : {}
    } catch {
      return {}
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(LEADS_COLUMNS_KEY, JSON.stringify(columnVisibility))
    } catch {
      // Storage blocked — the choice still applies for this session.
    }
  }, [columnVisibility])

  const table = useReactTable({
    data: leads,
    columns: columns.filter((column) =>
      (canManage || column.id !== 'select') && (showEmail || column.id !== 'emailVerification'),
    ),
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: pages,
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
  })

  const handleSearch = () => {
    setFilters((f) => ({ ...f, search: searchInput, page: 1 }))
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <section>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">Leads</h1>
            {/* Counts belong in one quiet line, not three boxed stats. Page and
                selection state are already visible in the pager and the bulk
                action bar; repeating them as headline figures was noise. */}
            <p className="mt-1 text-[13px] text-text-secondary">
              <span className="tabular-nums">{total.toLocaleString()}</span>{' '}
              {total === 1 ? 'lead' : 'leads'}
              {canManage && selectedCount > 0 && (
                <>
                  {' · '}
                  <span className="tabular-nums text-text-primary">{selectedCount.toLocaleString()}</span>{' '}
                  selected
                </>
              )}
            </p>
          </div>
          <div className="flex w-full flex-col items-stretch gap-3 xl:max-w-3xl">
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                  placeholder="Search name, company, or mobile…"
                  className={cn(
                    'w-full pl-10 pr-4 py-2.5 rounded-md text-sm',
                    'bg-surface-raised border border-border',
                    'text-text-primary placeholder:text-text-muted',
                    'focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/30',
                    'transition-all',
                  )}
                />
              </div>
              <button
                onClick={() => setShowFilters(!showFilters)}
                title="Filters"
                aria-label="Filters"
                aria-pressed={showFilters}
                className={cn(
                  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors',
                  showFilters
                    ? 'border-border-strong bg-surface-raised text-text-primary'
                    : 'border-border bg-surface text-text-secondary hover:bg-surface-raised hover:text-text-primary',
                )}
              >
                <Filter className="h-4 w-4" />
              </button>

              {/* Saved views. The trigger names the active view so the current
                  filter state is legible without opening the menu. */}
              <DropdownMenu
                onOpenChange={(open) => {
                  if (!open) {
                    setSavingView(false)
                    setNewViewName('')
                  }
                }}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Saved views"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[13px] text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    <span className="max-w-[10rem] truncate">{activeView?.name ?? 'Views'}</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel>Saved views · this browser</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {views.length === 0 ? (
                    <p className="px-2 py-1.5 text-[12px] text-text-muted">
                      No saved views yet. Filter the list, then save it.
                    </p>
                  ) : (
                    views.map((view) => (
                      <div
                        key={view.id}
                        className="flex items-center gap-1 rounded-sm px-1 hover:bg-surface-raised"
                      >
                        <button
                          type="button"
                          onClick={() => applyView(view)}
                          className={cn(
                            'min-w-0 flex-1 truncate py-1.5 text-left text-[13px]',
                            activeView?.id === view.id
                              ? 'font-medium text-text-primary'
                              : 'text-text-secondary',
                          )}
                        >
                          {view.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete view ${view.name}`}
                          onClick={() => persistViews(views.filter((v) => v.id !== view.id))}
                          className="shrink-0 rounded-sm p-1 text-text-muted hover:text-danger"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  )}
                  <DropdownMenuSeparator />
                  {savingView ? (
                    <div className="flex items-center gap-1 p-1">
                      <input
                        autoFocus
                        value={newViewName}
                        onChange={(e) => setNewViewName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            commitNewView()
                          }
                          if (e.key === 'Escape') setSavingView(false)
                        }}
                        placeholder="Name this view"
                        className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-surface px-2 text-[12px] focus:border-focus focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={commitNewView}
                        disabled={!newViewName.trim()}
                        className="shrink-0 rounded-sm bg-accent px-2 py-1 text-[12px] text-accent-fg disabled:opacity-40"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSavingView(true)}
                      className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1.5 text-left text-[13px] text-text-secondary hover:bg-surface-raised hover:text-text-primary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Save current filters
                    </button>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Column visibility. Which columns matter varies by role and by
                  task, so the choice is remembered per browser. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title="Columns"
                    aria-label="Choose columns"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary"
                  >
                    <Columns3 className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel>Columns</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {table
                    .getAllLeafColumns()
                    .filter((column) => column.id !== 'select' && column.id !== 'actions')
                    .map((column) => (
                      <DropdownMenuCheckboxItem
                        key={column.id}
                        checked={column.getIsVisible()}
                        onCheckedChange={(value) => column.toggleVisibility(Boolean(value))}
                        onSelect={(event) => event.preventDefault()}
                      >
                        {typeof column.columnDef.header === 'string'
                          ? column.columnDef.header
                          : column.id}
                      </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {canManage && !filters.emailVerdict && total > 0 && selectedCount === 0 && !selection.all && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" disabled={!canSelect}
                  onClick={() => setSelection({ filterKey, all: true, ids: new Set() })}>
                  Select all {total.toLocaleString()} results
                </Button>
                <Button size="sm" variant="secondary" disabled={!canSelect} pending={exportMutation.isPending}
                  onClick={() => exportMutation.mutate({ filters: audienceFilters, excludedLeadIds: [] })}>
                  Export results CSV
                </Button>
              </div>
            )}

            {canManage && leads.length > 0 && (
              <button
                type="button"
                className="self-start rounded-md border border-border px-3 py-2 text-sm text-text-secondary md:hidden"
                disabled={!canSelect}
                onClick={() => selectPage(!pageIsSelected)}
              >
                {pageIsSelected ? 'Deselect this page' : 'Select this page'}
              </button>
            )}
            {canManage && (selectedCount > 0 || selection.all) && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-raised px-3 py-2">
                <span className="text-sm text-text-secondary" aria-live="polite">
                  {selectedCount.toLocaleString()} selected
                </span>
                {!filters.emailVerdict && !selection.all && total > selectedCount && (
                  <Button size="sm" variant="ghost" disabled={!canSelect}
                    onClick={() => setSelection({ filterKey, all: true, ids: new Set() })}>
                    Select all {total.toLocaleString()} results
                  </Button>
                )}
                {canVerify && selectedEmailIds && selectedEmailIds.length > 0 && (
                  <Button size="sm" variant="secondary"
                    disabled={!canSelect || checks.busy || selectedEmailIds.length > 20_000}
                    leftIcon={<MailCheck className="size-4" />}
                    onClick={() => checks.verify(selectedEmailIds)}
                  >
                    Recheck selected emails
                  </Button>
                )}
                {canVerify && !selectedEmailIds && (
                  <span className="text-xs text-text-secondary">Select individual leads or a page to verify email addresses.</span>
                )}
                {campaigns.includes('whatsapp') && <Button
                  size="sm"
                  leftIcon={<MessageSquare className="size-4" />}
                  disabled={!canSelect || selectedCount === 0}
                  onClick={() => setCampaignAudience(selection.all
                    ? { filters: audienceFilters, excludedLeadIds: [...selection.ids] }
                    : { leadIds: [...selection.ids], requireNoOutreach: filters.outreachHistory === 'never_attempted' })}
                >
                  Create WhatsApp campaign
                </Button>}
                <Button size="sm" variant="secondary" disabled={!canSelect || selectedCount === 0}
                  onClick={() => setBulkEdit({ count: selectedCount, selection: selection.all
                    ? { filters: audienceFilters, excludedLeadIds: [...selection.ids] }
                    : { leadIds: [...selection.ids] } })}>
                  Manage leads
                </Button>
                <Button size="sm" variant="secondary" disabled={!canSelect || selectedCount === 0} pending={exportMutation.isPending}
                  onClick={() => exportMutation.mutate(selection.all
                    ? { filters: audienceFilters, excludedLeadIds: [...selection.ids] }
                    : { leadIds: [...selection.ids] })}>
                  Export selected CSV
                </Button>
                <button
                  onClick={() => setSelection(emptySelection(filterKey))}
                  className="rounded-lg px-2 py-1.5 text-xs font-medium text-text-muted transition-colors hover:text-text-primary"
                  aria-label="Clear selection"
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {checks.notice}
      {canManage && filters.emailVerdict && (
        <p className="text-xs text-text-secondary">
          Email check · {verdictLabels[filters.emailVerdict]}. Select leads on this page to export or edit these results.
          <button className="ml-2 underline" onClick={() => setFilters((f) => ({ ...f, emailVerdict: undefined, page: 1 }))}>Clear email filter</button>
        </p>
      )}

      {/* Filter bar */}
      {showFilters && (
        <div className="glass rounded-lg p-4 animate-slide-up">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">
              Filters
            </p>
            <span className="text-xs text-text-muted">
              {hasActiveFilters ? 'Active filters applied' : `${total} total leads`}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            <select
              aria-label="Filter by country"
              value={filters.country ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, country: e.target.value || undefined, page: 1 }))}
              className={filterSelectClass}
            >
              <option value="">All countries</option>
              {filters.country && !countryData?.countries.some((item) => item.country === filters.country) && (
                <option value={filters.country}>{filters.country}</option>
              )}
              {(countryData?.countries ?? []).map(({ country, count }) => (
                <option key={country} value={country}>{country} ({count.toLocaleString()})</option>
              ))}
            </select>
            {showEmail && (
              <select
                aria-label="Filter by email verification"
                value={filters.emailVerdict ?? ''}
                onChange={(e) => setFilters((f) => ({ ...f, emailVerdict: (e.target.value || undefined) as EmailVerdict | undefined, page: 1 }))}
                className={filterSelectClass}
              >
                <option value="">All email checks</option>
                {Object.entries(verdictLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            )}
            <select
              aria-label="Filter by lead status"
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value, page: 1 }))}
              className={filterSelectClass}
            >
              {STATUS_OPTIONS.filter(opt => opt.value !== 'wa_unavailable' || isEnabled('whatsapp')).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={filters.outreachHistory ?? ''}
              onChange={(e) => setFilters((f) => ({
                ...f,
                outreachHistory: e.target.value ? e.target.value as LeadFilters['outreachHistory'] : undefined,
                page: 1,
              }))}
              aria-label="Filter by outreach history"
              className={filterSelectClass}
            >
              <option value="">All outreach history</option>
              <option value="never_attempted">No recorded outreach attempts</option>
              <option value="no_acceptance">No accepted sends</option>
              <option value="accepted">Has accepted sends</option>
            </select>
            {isEnabled('whatsapp') && <>
            <select
              aria-label="Filter by WhatsApp availability"
              value={filters.whatsappAvailability ?? ''}
              onChange={(e) => setFilters((f) => ({
                ...f, whatsappAvailability: (e.target.value || undefined) as LeadFilters['whatsappAvailability'], page: 1,
              }))}
              className={filterSelectClass}
            >
              <option value="">Any WhatsApp availability</option>
              <option value="no_known_issue">No known WhatsApp delivery issue</option>
              <option value="available">WhatsApp confirmed available</option>
              <option value="unverified">WhatsApp availability unverified</option>
              <option value="unavailable">WhatsApp unavailable or undeliverable</option>
            </select>
            <select
              aria-label="Filter by WhatsApp consent"
              value={filters.whatsappConsent ?? ''}
              onChange={(e) => setFilters((f) => ({
                ...f, whatsappConsent: (e.target.value || undefined) as LeadFilters['whatsappConsent'], page: 1,
              }))}
              className={filterSelectClass}
            >
              <option value="">Any WhatsApp consent record</option>
              <option value="attested">WhatsApp opt-in attested</option>
              <option value="unrecorded">No WhatsApp opt-in attestation</option>
              <option value="opted_out">WhatsApp opted out</option>
            </select>
            </>}

            <select
              value={selectedSource}
              onChange={(e) => setFilters((f) => ({ ...f, source: undefined, leadSource: e.target.value || undefined, page: 1 }))}
              aria-label="Filter by source"
              className={filterSelectClass}
            >
              <option value="">{sourceError ? 'Sources unavailable' : 'All sources'}</option>
              {selectedSource && !sourceSections.some(({ options }) => options.some(({ value }) => value === selectedSource)) && (
                <option value={selectedSource}>{sourceLabel(selectedSource.slice(selectedSource.indexOf(':') + 1))}</option>
              )}
              {sourceSections.filter(({ options }) => options.length > 0).map(({ label, options }) => (
                <optgroup key={label} label={label}>
                  {options.map(({ value, label: name, count }) => (
                    <option key={value} value={value}>
                      {value === `source:${name}` ? sourceLabel(name) : name} ({count.toLocaleString()})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <select
              aria-label="Sort leads by"
              value={filters.sortBy}
              onChange={(e) => setFilters((f) => ({ ...f, sortBy: e.target.value, page: 1 }))}
              className={filterSelectClass}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              onClick={() =>
                setFilters((f) => ({ ...f, sortDir: f.sortDir === 'asc' ? 'desc' : 'asc' }))
              }
              className="w-full rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm text-text-secondary transition-colors hover:text-text-primary"
            >
              {filters.sortDir === 'asc' ? '↑ Ascending' : '↓ Descending'}
            </button>

            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-sm text-danger transition-colors hover:bg-danger-muted"
              >
                <X className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>
          <details
            className="mt-3 text-sm text-text-secondary"
            onToggle={(event) => setShowTagFilter(event.currentTarget.open)}
          >
            <summary className="w-fit cursor-pointer select-none hover:text-text-primary">
              {filters.tags ? `Tag · ${tagLabel(filters.tags)}` : 'Filter by tag'}
            </summary>
            <select
              aria-label="Filter by tag"
              className={cn(filterSelectClass, 'mt-2 sm:max-w-xs')}
              value={filters.tags ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, tags: e.target.value, page: 1 }))}
            >
              <option value="">All tags</option>
              {filters.tags && !tagData?.tags.some(({ tag }) => tag === filters.tags) && (
                <option value={filters.tags}>{tagLabel(filters.tags)}</option>
              )}
              {(tagData?.tags ?? []).filter(item => item.tag !== 'whatsapp_opt_in_attested' || showWhatsApp).map(({ tag, count }) => (
                <option key={tag} value={tag}>{tagLabel(tag)} ({count.toLocaleString()})</option>
              ))}
            </select>
          </details>
        </div>
      )}

      {leadsError && (
        <ErrorState
          compact
          title="Could not refresh leads"
          description={
            data
              ? 'The displayed results may be out of date. Retry before acting on this list.'
              : 'Lead data is unavailable. This is not an empty workspace.'
          }
          onRetry={() => void refetchLeads()}
        />
      )}
      {isPlaceholderData && (
        <p role="status" className="text-xs text-text-muted">
          Updating filters · previous results remain visible
        </p>
      )}
      {canSelect && leads.length > 0 && (
        <LeadQuality key={JSON.stringify([dashboardScope, pooledFilters])} leads={leads} onOpen={setSelectedLead} />
      )}
      {/* Table */}
      <div className="glass rounded-lg overflow-hidden">
        {isLoading ? (
          <SkeletonTable rows={10} className="border-0 rounded-none shadow-none" />
        ) : leadsError && !data ? null : leads.length === 0 ? (
          <EmptyLeadsState
            hasActiveFilters={hasActiveFilters}
            onReset={clearFilters}
          />
        ) : (
          <>
            <div className="divide-y divide-border-subtle md:hidden">
              {leads.map((lead) => {
                const isSelected = rowIsSelected(lead.id)

                return (
                  <div
                    key={lead.id}
                    className={cn('p-4 transition-colors', isSelected && 'bg-accent-muted/20')}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${lead.name}`}
                        checked={isSelected}
                        disabled={!canSelect}
                        onChange={() => toggleSelect(lead.id)}
                        className="mt-1 rounded border-border accent-accent"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <button
                              onClick={() => setSelectedLead(lead)}
                              className="block truncate text-left text-sm font-medium text-text-primary transition-colors hover:text-accent"
                            >
                              {lead.name}
                            </button>
                            <p className="mt-0.5 truncate text-xs text-text-muted">
                              {lead.company || (lead.mobile && !lead.mobile.startsWith('no-phone:') ? lead.mobile : lead.email || 'No phone number')}
                            </p>
                          </div>
                          <button
                            onClick={() => setSelectedLead(lead)}
                            className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-accent-muted hover:text-accent"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2">
                          <Badge variant={leadStatusVariant(lead.status)} size="md">
                            {lead.status.replace('_', ' ')}
                          </Badge>
                          {lead.leadTier ? (
                            <Badge variant={leadTierVariant(lead.leadTier)} size="md">
                              {lead.leadTier}
                            </Badge>
                          ) : (
                            <Badge size="md">—</Badge>
                          )}
                          <Badge size="md">{lead.score ?? '—'} score</Badge>
                        </div>

                        {showEmail && lead.email?.trim() && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-text-secondary">Email</span>
                            <EmailCheckBadge lead={lead} />
                            {canVerify && (
                              <button type="button" className="ml-auto py-2 font-medium text-accent disabled:opacity-50"
                                disabled={!canSelect || checks.busy} onClick={() => checks.verify([lead.id])}>
                                {lead.emailVerification ? 'Recheck email' : 'Verify email'}
                              </button>
                            )}
                            {lead.emailVerification?.reasonText && (
                              <p className="w-full text-text-secondary">{lead.emailVerification.reasonText}</p>
                            )}
                          </div>
                        )}
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-text-muted">
                          <span className="rounded-md bg-surface-raised px-3 py-2">
                            Source:{' '}
                            <span className="text-text-secondary">
                              {lead.source ? sourceLabel(lead.source) : '—'}
                            </span>
                          </span>
                          <span className="rounded-md bg-surface-raised px-3 py-2">
                            Created:{' '}
                            <span className="text-text-secondary">
                              {formatRelativeTime(lead.createdAt)}
                            </span>
                          </span>
                          <span className="rounded-md bg-surface-raised px-3 py-2">
                            Last touch:{' '}
                            <span className="text-text-secondary">
                              {lead.lastMessageAt ? formatRelativeTime(lead.lastMessageAt) : '—'}
                            </span>
                          </span>
                          <span className="rounded-md bg-surface-raised px-3 py-2">
                            Follow-ups{' '}
                            <span className="text-text-secondary">
                              {(showWhatsApp ? lead.followupCount ?? 0 : 0) + (showEmail ? lead.emailFollowupCount ?? 0 : 0)}
                            </span>
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => toggleLeadAutomation(lead)}
                            disabled={
                              !canEdit ||
                              (leadAutomationMutation.isPending &&
                                leadAutomationMutation.variables?.leadId === lead.id)
                            }
                            className={cn(
                              'inline-flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50',
                              lead.status === 'paused'
                                ? 'bg-success-muted text-success hover:bg-success/20'
                                : 'bg-warning-muted text-warning hover:bg-warning/20',
                            )}
                          >
                            {leadAutomationMutation.isPending &&
                            leadAutomationMutation.variables?.leadId === lead.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : lead.status === 'paused' ? (
                              <Play className="h-3.5 w-3.5" />
                            ) : (
                              <Pause className="h-3.5 w-3.5" />
                            )}
                            {lead.status === 'paused' ? 'Resume automation' : 'Pause automation'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedLead(lead)}
                            className="inline-flex items-center gap-2 rounded-md bg-surface-raised px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:bg-surface"
                          >
                            <Eye className="h-3.5 w-3.5 text-text-muted" />
                            View details
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="hidden md:block">
              <DataTable
                table={table}
                minWidth={980}
                onRowClick={(lead) => setSelectedLead(lead)}
                isRowSelected={(lead) => rowIsSelected(lead.id)}
                onToggleSelect={(lead) => toggleSelect(lead.id)}
                sortFieldFor={(columnId) => COLUMN_SORT_FIELD[columnId]}
                activeSort={{ by: filters.sortBy, dir: filters.sortDir }}
                onSort={handleSort}
              />
            </div>
          </>
        )}

        {/* Pagination */}
        {pages > 1 && (
          <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-text-muted text-sm">
              Page {filters.page} of {pages} · {total} leads
            </p>
            <div className="flex flex-wrap items-center gap-1">
              <button
                disabled={filters.page === 1}
                onClick={() => setFilters((f) => ({ ...f, page: (f.page || 1) - 1 }))}
                className="p-2 rounded-lg text-text-secondary hover:bg-surface-raised disabled:opacity-30 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              {Array.from({ length: Math.min(5, pages) }, (_, i) => {
                const start = Math.max(1, Math.min((filters.page || 1) - 2, pages - 4))
                const page = start + i
                if (page > pages) return null
                return (
                  <button
                    key={page}
                    onClick={() => setFilters((f) => ({ ...f, page }))}
                    className={cn(
                      'w-8 h-8 rounded-lg text-sm font-medium transition-colors',
                      page === filters.page
                        ? 'bg-accent text-accent-fg'
                        : 'text-text-secondary hover:bg-surface-raised',
                    )}
                  >
                    {page}
                  </button>
                )
              })}
              <button
                disabled={filters.page === pages}
                onClick={() => setFilters((f) => ({ ...f, page: (f.page || 1) + 1 }))}
                className="p-2 rounded-lg text-text-secondary hover:bg-surface-raised disabled:opacity-30 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Row-action delete confirm */}
      <ConfirmDialog
        open={!!deleteConfirmLead}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirmLead(null)
        }}
        title={`Delete "${deleteConfirmLead?.name}"?`}
        description="This permanently removes the lead and its message history. This action cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteConfirmLead) deleteLeadMutation.mutate(deleteConfirmLead)
        }}
      />

      {canManage && campaigns.includes('whatsapp') && campaignAudience && (
        <WhatsAppCampaignComposer
          audience={campaignAudience}
          onClose={() => setCampaignAudience(null)}
          onCreated={() => setSelection(emptySelection(filterKey))}
        />
      )}
      {canManage && bulkEdit && (
        <BulkLeadEditor selection={bulkEdit.selection} count={bulkEdit.count}
          onClose={() => setBulkEdit(null)}
          onApplied={() => {
            setBulkEdit(null)
            setFilters(current => ({ ...current, page: 1 }))
            setSelection(emptySelection(filterKey))
          }} />
      )}

      {/* Lead Detail Drawer */}
      <LeadDetailDrawer
        lead={selectedLead}
        onClose={closeLeadDetail}
        onLeadUpdated={(lead) => setSelectedLead(lead)}
        onToggleAutomation={toggleLeadAutomation}
        automationPending={Boolean(
          selectedLead &&
          leadAutomationMutation.isPending &&
          leadAutomationMutation.variables?.leadId === selectedLead.id,
        )}
      />
    </div>
  )
}

function EmptyLeadsState({
  hasActiveFilters,
  onReset,
}: {
  hasActiveFilters: boolean
  onReset: () => void
}) {
  return (
    <EmptyState
      icon={Filter}
      title={hasActiveFilters ? 'No leads match the current filters' : 'No leads yet'}
      description={
        hasActiveFilters
          ? 'Broaden the filter set or clear the search to bring the full lead pool back into view.'
          : 'New imports and synced leads will appear here once the workspace starts receiving records.'
      }
      className="border-none py-20 bg-transparent"
      action={hasActiveFilters && <Button onClick={onReset}>Clear filters</Button>}
    />
  )
}
