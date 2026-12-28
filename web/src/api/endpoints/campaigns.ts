import { api } from '../client'
import type { Campaign, CampaignLead, Lead } from '../types'
import type { LeadFilters } from './leads'
import type { ApprovedWhatsAppTemplate } from './whatsapp'

export type WhatsAppCampaignAudience =
  | { leadIds: number[]; requireNoOutreach?: boolean }
  | { filters: LeadFilters; excludedLeadIds?: number[] }

export type WhatsAppVariableField = 'firstName' | 'name' | 'company' | 'country' | 'product' | 'quantity'
export type WhatsAppTemplateParameter = { field: WhatsAppVariableField } | { text: string }

export interface WhatsAppCampaignPreviewInput {
  audience: WhatsAppCampaignAudience
  limit?: number
  whatsappSenderAccountId: number
  template: {
    name: string
    language: string
    parameters: WhatsAppTemplateParameter[]
  }
}

export interface WhatsAppCampaignRecipient {
  id: number
  name: string
  country: string | null
  mobile: string | null
  previewBody: string
}

export interface WhatsAppCampaignPreview {
  token: string
  selectedCount: number
  eligibleCount: number
  eligible: WhatsAppCampaignRecipient[]
  exclusions: Array<{ id: number; name?: string; reason: string }>
  template: ApprovedWhatsAppTemplate
}

export interface CampaignSendingWindow {
  insideWindow: boolean
  nextOpenAt: string | null
  start: number
  end: number
  timezone: string
  canOverride: boolean
}

export interface CampaignListResponse {
  campaigns: Campaign[]
  total: number
  page: number
  pages: number
  summary?: {
    byStatus: Record<string, number>
    totalLeads: number
    sentCount: number
    replyCount: number
    failedCount: number
  }
}

export interface CampaignMutationPayload {
  name: string
  description?: string | null
  messageTemplate: string
  targetFilter?: string | Record<string, unknown> | null
  channel?: Campaign['channel']
  emailSubject?: string | null
  senderAccountId?: number | null
  emailSenderAccountId?: number | null
  whatsappSenderAccountId?: number | null
  waCampaignName?: string | null
  emailTemplateId?: number | null
  variantBTemplate?: string | null
  variantBSubject?: string | null
}

export interface CampaignPreviewLeadsResponse {
  emailVerificationRequired?: boolean
  verification?: { counts: Record<string, number>; warning: string | null; unknownPercent: number; unknownPolicy: 'hold' | 'send' }
  count: number
  sample: Lead[]
  matchedCount?: number
  excludedCount?: number
  exclusionCounts?: Record<string, number>
}

export interface CampaignLeadsResponse {
  leads: Array<
    CampaignLead & {
      lead: Pick<Lead, 'name' | 'mobile' | 'status' | 'score' | 'country'>
    }
  >
  total: number
  page: number
  pages: number
  campaignUpdatedAt: string | null
  launchReview?: { token: string; recipientCount: number } | null
  recipientCountries?: Array<string | null>
}

export const campaignsApi = {
  list: (
    filters: {
      page?: number
      limit?: number
      status?: string
      search?: string
      sortBy?: string
      sortOrder?: 'asc' | 'desc'
    } = {},
  ) => {
    const params = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return
      params.set(key, String(value))
    })
    const query = params.toString()
    return api.get<CampaignListResponse>(`/campaigns${query ? `?${query}` : ''}`)
  },

  get: (id: number) => api.get<Campaign>(`/campaigns/${id}`),

  create: (data: CampaignMutationPayload) => api.post<Campaign>('/campaigns', data),

  update: (id: number, data: Partial<CampaignMutationPayload> & { editRevision?: string }) =>
    api.patch<Campaign>(`/campaigns/${id}`, data),

  remove: (id: number) => api.delete<{ success: boolean; deleted: number }>(`/campaigns/${id}`),

  populate: (id: number) => api.post(`/campaigns/${id}/populate`),

  start: (id: number, reviewToken: string, overrideSendingHours = false) =>
    api.post(`/campaigns/${id}/start`, {
      reviewToken,
      ...(overrideSendingHours ? { overrideSendingHours } : {}),
    }),

  pause: (id: number) => api.post(`/campaigns/${id}/pause`),

  schedule: (id: number, scheduledAt: string, timezone: string, reviewToken: string) =>
    api.post<Campaign>(`/campaigns/${id}/schedule`, { scheduledAt, timezone, reviewToken }),

  cancelSchedule: (id: number) => api.delete(`/campaigns/${id}/schedule`),

  previewLeads: (filter: Record<string, unknown> = {}, channel: Campaign['channel'] = 'whatsapp', whatsappSenderAccountId?: number | null) =>
    api.post<CampaignPreviewLeadsResponse>('/campaigns/preview-leads', { filter, channel, ...(whatsappSenderAccountId ? { whatsappSenderAccountId } : {}) }),

  previewWhatsApp: (input: WhatsAppCampaignPreviewInput) =>
    api.post<WhatsAppCampaignPreview>('/campaigns/whatsapp-audience/preview', input),

  createWhatsApp: (input: WhatsAppCampaignPreviewInput & { name: string; reviewToken: string; requestId: string }) =>
    api.post<Campaign>('/campaigns/whatsapp-audience', input),

  sendingWindow: () => api.get<CampaignSendingWindow>('/campaigns/sending-window'),

  testSend: (id: number, testEmail?: string) =>
    api.post<{ success: boolean; sentTo: string; subject: string; messageId?: string }>(
      `/campaigns/${id}/test-send`,
      testEmail ? { testEmail } : {},
    ),

  getLeads: (id: number, filters: { page?: number; limit?: number; status?: string; launchReview?: 1 } = {}) => {
    const params = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return
      params.set(key, String(value))
    })
    const query = params.toString()
    return api.get<CampaignLeadsResponse>(`/campaigns/${id}/leads${query ? `?${query}` : ''}`)
  },
}
