import { api } from '../client'
import type {
  InboxSendResponse,
  Lead,
  LeadEnrichmentResponse,
  LeadInsightsResponse,
  Message,
  PaginatedResponse,
} from '../types'

export interface EmailCheckJob {
  id: string
  status: string
  total: number
  checked: number
  error?: string | null
}

export interface LeadFilters {
  emailVerdict?: import('../../lib/lead-verification').EmailVerdict
  page?: number
  limit?: number
  hasQueuedMessages?: boolean
  status?: string
  outreachHistory?: 'accepted' | 'no_acceptance' | 'never_attempted'
  country?: string
  whatsappAvailability?: 'available' | 'unverified' | 'unavailable' | 'no_known_issue'
  whatsappConsent?: WhatsAppConsentStatus
  tier?: string
  source?: string
  leadSource?: string
  tags?: string
  search?: string
  sortBy?: string
  sortOrder?: 'asc' | 'desc'
  sortDir?: 'asc' | 'desc'
  assignedToId?: number | 'unassigned'
  assignedMemberKey?: string
  scope?: 'mine'
  poolId?: number | null
}

interface LeadListResponse {
  leads: Lead[]
  total: number
  page: number
  pages: number
}

interface LeadSourceOption {
  value: string
  label: string
  count: number
}

export type WhatsAppConsentStatus = 'attested' | 'unrecorded' | 'opted_out'

export interface WhatsAppConsentRecord {
  status: WhatsAppConsentStatus
  allChannelOptOut: boolean
  providerOptOut: boolean
  updatedAt: string | null
  reason: string | null
}

export type BulkLeadSelection = { leadIds: number[] } | { filters: LeadFilters; excludedLeadIds: number[] }
export type BulkLeadAction = 'pause' | 'resume' | 'status' | 'assign' | 'consent' | 'tag' | 'untag' | 'delete'
export interface BulkLeadChange {
  action: BulkLeadAction
  value?: string | null
  reason?: string
}
export interface BulkLeadReview {
  selected: number
  affected: number
  unchanged: number
  token: string
  samples: { id: number; name: string }[]
  skipped: { reason: string; count: number }[]
}

export const leadsApi = {
  verifyEmails: (leadIds: number[]) =>
    api.post<EmailCheckJob>('/email/verification/jobs', { leadIds, force: true }),
  getEmailCheck: (id: string) =>
    api.get<EmailCheckJob>(`/email/verification/jobs/${encodeURIComponent(id)}`),

  closeDeal: (leadId: number, dealValue: number) => api.patch(`/leads/${leadId}/deal`, { dealValue }),
  /** Distinct lead tags with counts, derived from the data rather than hardcoded. */
  getTags: () => api.get<{ tags: Array<{ tag: string; count: number }> }>('/leads/tags'),
  getSources: () => api.get<Record<'indiaMart' | 'general' | 'other', LeadSourceOption[]>>('/leads/sources'),
  getCountries: () => api.get<{ countries: Array<{ country: string; count: number }> }>('/leads/countries'),

  getLeads: (filters: LeadFilters = {}) => {
    const params = new URLSearchParams()
    Object.entries(filters).forEach(([key, val]) => {
      if (val === undefined || val === null || val === '') return
      if (key === 'sortDir') {
        params.set('sortOrder', String(val))
        return
      }
      params.set(key, String(val))
    })
    return api.get<LeadListResponse>(`/leads?${params}`).then((res) => {
      if (!res || !Array.isArray(res.leads) || !Number.isFinite(res.total))
        throw new Error('The lead response was incomplete.')
      return {
        data: res.leads,
        total: res.total,
        page: res.page,
        pages: res.pages,
      } satisfies PaginatedResponse<Lead>
    })
  },

  getLead: (id: number) => api.get<Lead>(`/leads/${id}`),
  getWhatsAppConsent: (id: number) => api.get<WhatsAppConsentRecord>(`/leads/${id}/whatsapp-consent`),
  updateWhatsAppConsent: (id: number, data: { status: WhatsAppConsentStatus; expectedStatus: WhatsAppConsentStatus; reason: string }) =>
    api.patch<WhatsAppConsentRecord>(`/leads/${id}/whatsapp-consent`, data),
  reviewBulkEdit: (selection: BulkLeadSelection, change: BulkLeadChange) =>
    api.post<BulkLeadReview>('/leads/bulk-edit/preview', { selection, change }),
  applyBulkEdit: (selection: BulkLeadSelection, change: BulkLeadChange, token: string, confirmation: string) =>
    api.post<{ updated: number }>('/leads/bulk-edit', { selection, change, token, confirmation }),

  getLeadMessages: (id: number) => api.get<Message[]>(`/leads/${id}/messages`),

  getLeadInsights: (id: number) => api.get<LeadInsightsResponse>(`/leads/${id}/insights`),

  getLeadEnriched: (id: number) => api.get<LeadEnrichmentResponse>(`/leads/${id}/enriched`),

  enrichLead: (id: number) => api.post<LeadEnrichmentResponse>(`/leads/${id}/enrich`),

  sendEmail: (
    id: number,
    data: {
      subject?: string
      body?: string
      htmlBody?: string
      accountId?: number | null
      replyToMessageId?: number | null
    },
  ) => api.post<InboxSendResponse>(`/leads/${id}/email/send`, data),

  sendEmailTemplate: (
    id: number,
    data: {
      templateId: number
      accountId?: number | null
      replyToMessageId?: number | null
    },
  ) => api.post<InboxSendResponse>(`/leads/${id}/email/send-template`, data),

  assignEmailAccount: (id: number, assignedEmailAccountId: number | null) =>
    api.post<{ success: boolean; leadId: number; assignedEmailAccountId: number | null }>(
      `/leads/${id}/assign-email-account`,
      { assignedEmailAccountId },
    ),

  updateLead: (id: number, data: Partial<Lead> & { expectedStatus?: Lead['status']; expectedTags?: string | null }) => api.patch<Lead>(`/leads/${id}`, data),
  setOutreachPaused: (id: number, outreachPaused: boolean) => api.patch<Lead>(`/leads/${id}`, { outreachPaused }),

  deleteLead: (id: number) => api.delete(`/leads/${id}`),

  bulkAction: (ids: number[], action: string, payload?: Record<string, unknown>) =>
    api.post<{ updated?: number; deleted?: number; action: string }>('/leads/bulk', {
      ids,
      action,
      payload,
    }),

  // Draft a first-contact WhatsApp message from the tier-aware templates and pick
  // the next round-robin sender account (server skips the client-relations
  // number + honors daily caps). Does NOT send — preview, then sendWhatsApp().
  draftAiOutreach: (id: number) => api.post<AiOutreachDraft>(`/leads/${id}/ai-outreach/draft`),

  // Send a WhatsApp message to a lead. accountId forces a specific sender so the
  // message goes from the same account whose persona drafted it.
  sendWhatsApp: (id: number, message: string, accountId?: number) =>
    api.post<SendWhatsAppResult>(`/leads/${id}/send`, { message, accountId }),

  // Draft a first-contact email from the templates using the
  // lead's verified sender account persona. Does NOT send — preview, then
  // sendEmail(). Returns 400 if the lead has no email, 409 if no verified sender.
  draftAiEmail: (id: number) => api.post<AiEmailDraft>(`/leads/${id}/ai-outreach/draft-email`),
}

export interface AiEmailDraft {
  subject: string
  body: string
  htmlBody: string
  accountId: number
  senderName: string
  senderEmail: string
}

export interface AiOutreachDraft {
  message: string
  accountId: number
  accountName: string
  accountPhone: string
}

export interface SendWhatsAppResult {
  success: boolean
  reason?: string
  message?: unknown
}
