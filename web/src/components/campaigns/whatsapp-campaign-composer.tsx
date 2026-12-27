import { useId, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, MessageSquare, Users } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { ApiClientError } from '@/api/client'
import {
  campaignsApi,
  type WhatsAppCampaignAudience,
  type WhatsAppCampaignPreview,
  type WhatsAppCampaignPreviewInput,
  type WhatsAppTemplateParameter,
  type WhatsAppVariableField,
} from '@/api/endpoints/campaigns'
import { supportsBodyParameters, whatsappApi } from '@/api/endpoints/whatsapp'
import type { Campaign } from '@/api/types'
import { ApprovedWhatsAppTemplateSelect } from '@/components/inbox/approved-whatsapp-template-select'
import {
  Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, Input, LoadingState,
} from '@/components/ui'
import { recipientReviewPage } from '@/lib/recipient-review'
import { cn, formatCount } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import { toast } from '@/stores/toast-store'
import { CampaignSchedulePanel } from './campaign-schedule-panel'
import { inputClass, StatusMark } from './campaign-shared'

const variableOptions: Array<{ value: WhatsAppVariableField; label: string }> = [
  { value: 'firstName', label: 'First name' },
  { value: 'name', label: 'Full name' },
  { value: 'company', label: 'Company' },
  { value: 'country', label: 'Country' },
  { value: 'product', label: 'Product' },
  { value: 'quantity', label: 'Quantity' },
]

const exclusionLabels: Record<string, string> = {
  duplicate_whatsapp_destination: 'Duplicate WhatsApp destination',
  whatsapp_duplicate_recipient: 'Duplicate WhatsApp destination',
  lead_unavailable: 'Lead unavailable in this workspace',
  lead_paused: 'Outreach paused',
  lead_closed: 'Closed lead',
  lead_replied: 'Already replied',
  lead_engaged: 'Engaged lead',
  lead_opted_out: 'Opted out',
  lead_wa_unavailable: 'WhatsApp unavailable',
  lead_wa_undelivered: 'Previous WhatsApp delivery failed',
  prior_outreach: 'Previous outreach',
  prior_outreach_attempt: 'Previous outreach attempt',
  whatsapp_marketing_opted_out: 'Opted out of WhatsApp marketing',
  whatsapp_already_queued: 'Already queued for WhatsApp outreach',
  whatsapp_invalid_number: 'Invalid WhatsApp number',
  whatsapp_consent_unrecorded: 'WhatsApp consent unrecorded',
  whatsapp_opt_in_unrecorded: 'WhatsApp consent unrecorded',
  missing_template_variable: 'Missing template value',
  template_values_missing: 'Missing template value',
  recipient_limit: 'Outside recipient limit',
  audience_limit: 'Outside recipient limit',
  no_whatsapp_address: 'No WhatsApp destination',
}

function exclusionLabel(reason: string) {
  const key = reason.replace(/^whatsapp:/, '')
  return exclusionLabels[key] ?? key.replace(/_/g, ' ').replace(/^./, (char) => char.toUpperCase())
}

type Review = { input: WhatsAppCampaignPreviewInput; result: WhatsAppCampaignPreview; requestId: string }

export function WhatsAppCampaignComposer({
  audience,
  onClose,
  onCreated,
}: {
  audience: WhatsAppCampaignAudience
  onClose: () => void
  onCreated?: (id: number) => void
}) {
  const client = useQueryClient()
  const { pathname } = useLocation()
  const settingsFormId = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const dashboardScope = useAuthStore((state) => state.dashboardScope)
  const [name, setName] = useState('')
  const [senderId, setSenderId] = useState<number | null>(null)
  const [templateKey, setTemplateKey] = useState('')
  const [parameters, setParameters] = useState<Record<string, WhatsAppTemplateParameter>>({})
  const [limit, setLimit] = useState('')
  const [selection, setSelection] = useState(audience)
  const [review, setReview] = useState<Review | null>(null)
  const [saved, setSaved] = useState<Campaign | null>(null)
  const senderQuery = useQuery({
    queryKey: ['campaign-whatsapp-senders', dashboardScope],
    queryFn: () => whatsappApi.list(),
  })
  const senders = (senderQuery.data ?? []).filter((sender) => sender.enabled && sender.templatesReady)
  const sender = senders.find((candidate) => candidate.id === senderId) ??
    (senders.length === 1 ? senders[0] : undefined)
  const templatesQuery = useQuery({
    queryKey: ['whatsapp-templates', sender?.id, dashboardScope],
    queryFn: () => whatsappApi.approvedTemplates(sender!.id),
    enabled: Boolean(sender),
    staleTime: 60_000,
  })
  const templates = templatesQuery.data?.templates ?? []
  const template = templates.find((row) => `${row.name}:${row.language}` === templateKey)
  const supported = template && ['MARKETING', 'UTILITY'].includes(template.category) &&
    supportsBodyParameters(template)
  const mapped = template?.bodyVariables.map((key) => parameters[key]) ?? []
  const limitValue = limit === '' ? undefined : Number(limit)
  const limitValid = limitValue === undefined ||
    (/^\d+$/.test(limit) && Number.isSafeInteger(limitValue) && limitValue >= 1 && limitValue <= 10_000)
  const hasSelection = !('leadIds' in selection) || selection.leadIds.length > 0
  const hasRemovedRecipients = 'leadIds' in audience && 'leadIds' in selection
    ? selection.leadIds.length < audience.leadIds.length
    : 'filters' in audience && 'filters' in selection &&
      (selection.excludedLeadIds?.length ?? 0) > (audience.excludedLeadIds?.length ?? 0)
  const missingVariable = template?.bodyVariables.find((key) => {
    const parameter = parameters[key]
    return !parameter || ('text' in parameter && !parameter.text.trim())
  })
  const setupHint = !hasSelection ? 'Restore the original selection to review recipients.'
    : !name.trim() ? 'Enter a campaign name.'
    : !sender ? 'Choose a WhatsApp sender.'
    : !template ? 'Choose an approved template.'
    : !supported ? 'Choose a supported text template.'
    : missingVariable ? `Fill in variable ${missingVariable}.`
    : !limitValid ? 'Correct the recipient limit.'
    : null
  const ready = setupHint === null

  const preview = useMutation({
    mutationFn: async (input: WhatsAppCampaignPreviewInput) => {
      const result = await campaignsApi.previewWhatsApp(input)
      if (!result?.token || !Array.isArray(result.eligible) || !Array.isArray(result.exclusions) ||
        result.eligible.length !== result.eligibleCount) {
        throw new Error('The full recipient list could not be loaded. Try reviewing again.')
      }
      return result
    },
    onSuccess: (result, input) => {
      setSelection(input.audience)
      setReview({ input, result, requestId: crypto.randomUUID() })
    },
  })
  const save = useMutation({
    retry: false,
    mutationFn: async (reviewed: Review) => {
      const campaign = await campaignsApi.createWhatsApp({
        ...reviewed.input,
        name: name.trim(),
        reviewToken: reviewed.result.token,
        requestId: reviewed.requestId,
      })
      if (!campaign) throw new Error('The saved campaign could not be confirmed. Retry to retrieve the draft.')
      return campaign
    },
    onSuccess: (campaign) => {
      setSaved(campaign)
      toast.success('Campaign draft saved with reviewed recipients')
      void client.invalidateQueries({ queryKey: ['campaigns'] })
      onCreated?.(campaign.id)
    },
  })
  const campaignQuery = useQuery({
    queryKey: ['campaign-detail', saved?.id],
    queryFn: () => campaignsApi.get(saved!.id),
    enabled: Boolean(saved),
    refetchInterval: (query) => query.state.data?.status === 'running' ? 5_000 : false,
  })
  const campaign = campaignQuery.data ?? saved
  const launch = useQuery({
    queryKey: ['campaign-leads', campaign?.id, campaign?.updatedAt, 'composer'],
    queryFn: () => campaignsApi.getLeads(campaign!.id, { limit: 1, launchReview: 1 }),
    enabled: Boolean(campaign && ['draft', 'paused', 'scheduled'].includes(campaign.status)),
  })

  const reviewAudience = () => {
    if (!sender || !template || !ready || preview.isPending) return
    preview.mutate({
      audience: selection,
      limit: limitValue,
      whatsappSenderAccountId: sender.id,
      template: { name: template.name, language: template.language, parameters: mapped },
    })
  }

  const removeRecipient = (leadId: number) => {
    if (!review) return
    const current = review.input.audience
    const updatedAudience = 'leadIds' in current
      ? { ...current, leadIds: current.leadIds.filter((id) => id !== leadId) }
      : { ...current, excludedLeadIds: [...(current.excludedLeadIds ?? []), leadId] }
    save.reset()
    if ('leadIds' in updatedAudience && updatedAudience.leadIds.length === 0) {
      setSelection(updatedAudience)
      setReview(null)
      return
    }
    preview.mutate({ ...review.input, audience: updatedAudience })
  }

  const setTemplate = (key: string) => {
    setTemplateKey(key)
    setParameters({})
  }
  const backToSettings = () => {
    save.reset()
    preview.reset()
    setReview(null)
    // Moving between steps removes the previously focused button.
    requestAnimationFrame(() => nameInput.current?.focus())
  }
  const canSave = Boolean(review && review.result.eligibleCount > 0 && !preview.isError &&
    !(save.error instanceof ApiClientError && save.error.status === 409))
  const title = campaign ? 'Campaign launch' : review ? 'Review recipients' : 'Create WhatsApp campaign'
  const description = campaign ? name.trim() : review
    ? 'Check who will receive the message and how it will read.'
    : 'Name the campaign, choose an approved template, and fill in its variables.'
  const busy = preview.isPending || save.isPending

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent
        size={review ? '2xl' : 'xl'}
        className="flex max-h-[90dvh] min-h-0 flex-col overflow-hidden"
        showClose={!busy && !campaign}
        onEscapeKeyDown={(event) => { if (busy || campaign) event.preventDefault() }}
        onInteractOutside={(event) => { if (busy || campaign) event.preventDefault() }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-0 space-y-4 overflow-y-auto">
          {campaign ? (
            <>
              <StatusMark status={campaign.status} />
              {launch.isError && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-danger" role="alert">
                  Could not load launch review.
                  <Button size="sm" variant="secondary" onClick={() => void launch.refetch()}>Retry</Button>
                </div>
              )}
              <CampaignSchedulePanel
                campaign={campaign}
                review={launch.data?.campaignUpdatedAt === campaign.updatedAt ? launch.data.launchReview ?? null : null}
                recipientCountries={review?.result.eligible.map((recipient) => recipient.country) ?? []}
              />
              {(campaign.status === 'running' || campaign.status === 'completed') && (
                <p className="text-sm text-text-secondary">Track accepted messages, deliveries and failures in the campaign.</p>
              )}
            </>
          ) : review ? (
            <AudienceReview
              key={review.result.token}
              review={review}
              busy={busy}
              removeRecipient={removeRecipient}
            />
          ) : (
            <form id={settingsFormId} className="space-y-4" onSubmit={(event) => {
              event.preventDefault()
              reviewAudience()
            }}>
              <p className="flex items-center gap-2 rounded-md border border-border bg-surface-raised px-3 py-2 text-sm text-text-secondary">
                <Users aria-hidden="true" className="h-4 w-4 shrink-0" />
                {'leadIds' in selection
                  ? `${formatCount(selection.leadIds.length)} selected ${selection.leadIds.length === 1 ? 'lead' : 'leads'}`
                  : 'All leads matching your selection filters'}
              </p>
              {hasRemovedRecipients && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setSelection(audience)}>
                  Restore original selection
                </Button>
              )}
              <fieldset className="grid gap-4 sm:grid-cols-2" disabled={busy}>
                <Input ref={nameInput} label="Campaign name" placeholder="e.g. UK customer follow-up" value={name}
                  autoComplete="off"
                  maxLength={200} onChange={(event) => setName(event.currentTarget.value)} required />
                <label className="block space-y-1.5 text-sm font-medium text-text-secondary">
                  <span>WhatsApp sender</span>
                  <select className={inputClass} value={sender?.id ?? ''} onChange={(event) => {
                    setSenderId(event.target.value ? Number(event.target.value) : null)
                    setTemplate('')
                  }}>
                    <option value="">{senderQuery.isPending ? 'Loading senders…' : 'Choose a WhatsApp sender'}</option>
                    {senders.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                {senderQuery.isError && <p role="alert" className="text-sm text-danger">{senderQuery.error.message}</p>}
                {!senderQuery.isPending && !senderQuery.isError && senders.length === 0 && (
                  <p className="text-sm text-text-muted">Connect a WhatsApp sender with template support in Integrations.</p>
                )}
                {sender && (
                  <label className="block space-y-1.5 text-sm font-medium text-text-secondary sm:col-span-2">
                    <span>Approved template</span>
                    <ApprovedWhatsAppTemplateSelect
                      className={inputClass}
                      templates={templates}
                      value={templateKey}
                      loading={templatesQuery.isPending}
                      onChange={setTemplate}
                    />
                  </label>
                )}
                {sender && templatesQuery.isError && (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-danger sm:col-span-2" role="alert">
                    {templatesQuery.error.message}
                    <Button size="sm" variant="secondary" onClick={() => void templatesQuery.refetch()}>Retry</Button>
                  </div>
                )}
                {sender && templatesQuery.isSuccess && templates.length === 0 && (
                  <p className="text-sm text-text-muted sm:col-span-2">This sender has no approved templates.</p>
                )}
                {template && (
                  <section aria-label="Approved template preview" className="space-y-3 sm:col-span-2">
                    <div className="space-y-1">
                      <h3 className="text-sm font-medium">Approved template preview</h3>
                      <p className="text-xs text-text-muted">Approved wording is read-only. Use the fields below to fill in the numbered variables.</p>
                    </div>
                    <MessagePreview body={template.body} footer={template.footer} />
                    {!supported && (
                      <p className="text-sm text-warning">Choose a text template with numbered body variables. This template has components this campaign can’t send.</p>
                    )}
                    {supported && template.bodyVariables.map((variable) => {
                      const parameter = parameters[variable]
                      const value = parameter ? 'field' in parameter ? parameter.field : 'text' : ''
                      return (
                        <div key={variable} className="grid gap-2 sm:grid-cols-2 sm:items-end">
                          <label className="block space-y-1.5 text-sm font-medium text-text-secondary">
                            <span>Variable {variable} · {'{{'}{variable}{'}}'}</span>
                            <select className={inputClass} value={value} onChange={(event) => {
                              const next = event.target.value
                              setParameters((current) => {
                                const updated = { ...current }
                                if (!next) delete updated[variable]
                                else updated[variable] = next === 'text' ? { text: '' } : { field: next as WhatsAppVariableField }
                                return updated
                              })
                            }}>
                              <option value="">Choose a value</option>
                              {variableOptions.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}
                              <option value="text">Same text for everyone</option>
                            </select>
                          </label>
                          {parameter && 'text' in parameter && (
                            <Input label={`Text for variable ${variable}`} value={parameter.text} maxLength={1000} required
                              onChange={(event) => {
                                const text = event.currentTarget.value
                                setParameters((current) => ({ ...current, [variable]: { text } }))
                              }}
                            />
                          )}
                        </div>
                      )
                    })}
                  </section>
                )}
                <Input label="Maximum recipients" type="text" inputMode="numeric"
                  placeholder="All eligible" value={limit} onChange={(event) => setLimit(event.target.value)}
                  error={limitValid ? undefined : 'Enter a whole number between 1 and 10,000.'}
                />
              </fieldset>
            </form>
          )}
          {preview.isPending && <LoadingState label="Checking the selected recipients…" />}
          {(preview.error || save.error) && (
            <p role="alert" className="text-sm text-danger">{(save.error || preview.error)?.message}</p>
          )}
        </DialogBody>
        <DialogFooter className="shrink-0">
          {!review && !campaign && setupHint && (
            <p className="mr-auto self-center text-xs text-text-muted">{setupHint}</p>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>{campaign ? 'Close' : 'Cancel'}</Button>
          {campaign ? (
            <Button asChild>
              <Link to={`${pathname.startsWith('/dev/shell/') ? '/dev/shell' : ''}/campaigns?id=${campaign.id}`} onClick={onClose}>View campaign</Link>
            </Button>
          ) : review ? (
            <>
              <Button variant="secondary" onClick={backToSettings} disabled={busy}
                leftIcon={<ArrowLeft aria-hidden="true" className="h-4 w-4" />}>Back</Button>
              <Button disabled={!canSave || busy} pending={save.isPending}
                onClick={() => save.mutate(review)}>Save draft and choose launch</Button>
            </>
          ) : (
            <Button type="submit" form={settingsFormId} disabled={!ready || busy} pending={preview.isPending}
              rightIcon={<ArrowRight aria-hidden="true" className="h-4 w-4" />}>
              Review recipients
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MessagePreview({ body, footer }: { body: string; footer?: string }) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-surface-raised p-3.5">
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text-primary">{body}</p>
      {footer && <p className="whitespace-pre-wrap break-words text-xs text-text-muted">{footer}</p>}
    </div>
  )
}

function AudienceReview({
  review,
  busy,
  removeRecipient,
}: {
  review: Review
  busy: boolean
  removeRecipient: (id: number) => void
}) {
  const { selectedCount, eligibleCount, eligible, exclusions } = review.result
  const [exclusionReason, setExclusionReason] = useState('')
  const [exclusionPage, setExclusionPage] = useState(0)
  const [search, setSearch] = useState('')
  const [requestedPage, setRequestedPage] = useState(0)
  const [selectedId, setSelectedId] = useState<number>()
  const { page, pages, pageRows, recipient, count } = recipientReviewPage(
    eligible, search, requestedPage, selectedId,
  )
  function setPage(next: number) {
    setRequestedPage(next)
    setSelectedId(undefined)
  }
  const exclusionCounts = new Map<string, number>()
  for (const { reason } of exclusions) {
    const label = exclusionLabel(reason)
    exclusionCounts.set(label, (exclusionCounts.get(label) ?? 0) + 1)
  }
  const filteredExclusions = exclusionReason
    ? exclusions.filter((item) => exclusionLabel(item.reason) === exclusionReason)
    : exclusions
  const exclusionsPerPage = 10
  const exclusionStart = exclusionPage * exclusionsPerPage
  const exclusionEnd = Math.min(exclusionStart + exclusionsPerPage, filteredExclusions.length)
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-surface-raised">
        {[
          ['Selected', selectedCount],
          ['Eligible', eligibleCount],
          ['Excluded', exclusions.length],
        ].map(([label, count]) => (
          <div key={label} className="min-w-0 px-3 py-2.5">
            <dt className="text-xs text-text-muted">{label}</dt>
            <dd className="font-semibold tabular-nums text-text-primary">{formatCount(Number(count))}</dd>
          </div>
        ))}
      </dl>
      {eligible.length > 0 ? (
        <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
          <section className="space-y-2" aria-label="Eligible recipients">
            <Input
              type="search"
              label="Search eligible recipients"
              placeholder="Name, #ID, country or phone"
              autoComplete="off"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(0)
              }}
              description="Search only filters this preview. The draft still includes all eligible recipients."
            />
            <p role="status" className="text-xs text-text-secondary">
              {count ? `${formatCount(count)} of ${formatCount(eligibleCount)} eligible recipients` : 'No matches. Clear the search to see all recipients.'}
            </p>
            {count > 0 && <ul key={JSON.stringify([page, search])} className="max-h-72 divide-y divide-border-subtle overflow-y-auto rounded-md border border-border">
              {pageRows.map((row) => (
                <li key={row.id} className={cn('flex items-center gap-2 px-3', recipient?.id === row.id && 'bg-surface-raised')}>
                  <button type="button" aria-pressed={recipient?.id === row.id}
                    className="min-w-0 flex-1 py-2.5 text-left focus-visible:outline-offset-2"
                    onClick={() => setSelectedId(row.id)}>
                    <span className="block truncate text-sm font-medium text-text-primary">{row.name || 'Lead'} <span className="text-xs font-normal text-text-muted">#{row.id}</span></span>
                    {(row.country || row.mobile) && (
                      <span className="block truncate text-xs text-text-muted">
                        {[row.country, row.mobile].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </button>
                  <Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${row.name || `lead ${row.id}`}`}
                    onClick={() => removeRecipient(row.id)}>Remove</Button>
                </li>
              ))}
            </ul>}
            {pages > 1 && (
              <nav aria-label="Recipient pages" className="flex items-center justify-between gap-2 text-xs text-text-muted">
                <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                <span>Page {page + 1} of {pages}</span>
                <Button variant="secondary" size="sm" disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>Next</Button>
              </nav>
            )}
          </section>
          {recipient && (
            <section aria-label="Personalized message" className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-medium text-text-primary">
                <MessageSquare aria-hidden="true" className="h-4 w-4" />
                Preview for {recipient.name || `lead ${recipient.id}`}
              </h3>
              <MessagePreview body={recipient.previewBody} />
            </section>
          )}
        </div>
      ) : (
        <p className="text-sm text-text-secondary">No recipients are eligible for this template. Review the exclusions or go back to change the setup.</p>
      )}
      {exclusions.length > 0 && (
        <details className="rounded-md border border-border px-3 py-2.5">
          <summary className="cursor-pointer text-sm font-medium text-text-primary">Why leads were excluded</summary>
          <label className="mt-3 block space-y-1 text-xs font-medium text-text-secondary">
            <span>Exclusion reason</span>
            <select className={inputClass} value={exclusionReason} onChange={(event) => {
              setExclusionReason(event.target.value)
              setExclusionPage(0)
            }}>
              <option value="">All reasons ({formatCount(exclusions.length)})</option>
              {[...exclusionCounts].sort((a, b) => b[1] - a[1]).map(([reason, count]) => (
                <option key={reason} value={reason}>{reason} ({formatCount(count)})</option>
              ))}
            </select>
          </label>
          <ul aria-label="Excluded leads" className="mt-3 divide-y divide-border-subtle border-y border-border">
            {filteredExclusions.slice(exclusionStart, exclusionEnd).map((item) => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5 [overflow-wrap:anywhere]">
                <span className="text-sm text-text-primary">{item.name || `Lead ${item.id}`}</span>
                <span className="text-xs text-text-muted">{exclusionLabel(item.reason)}</span>
              </li>
            ))}
          </ul>
          <nav aria-label="Excluded lead pages" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
            <Button type="button" variant="secondary" size="sm" disabled={exclusionPage === 0}
              onClick={() => setExclusionPage(exclusionPage - 1)}>Previous</Button>
            <span role="status" className="tabular-nums">
              {formatCount(exclusionStart + 1)}–{formatCount(exclusionEnd)} of {formatCount(filteredExclusions.length)}
            </span>
            <Button type="button" variant="secondary" size="sm" disabled={exclusionEnd === filteredExclusions.length}
              onClick={() => setExclusionPage(exclusionPage + 1)}>Next</Button>
          </nav>
        </details>
      )}
    </div>
  )
}
