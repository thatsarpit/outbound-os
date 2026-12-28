import type { Lead } from '@/api/types'
import { leadPhoneHref } from '../../../shared/leadPhone.js'

export const qualityLabels = {
  email: 'Missing email',
  phone: 'No dialable phone',
  company: 'Missing company',
}

export type QualityIssue = keyof typeof qualityLabels

// Presence and local dial formatting only. A WhatsApp user ID may still be
// usable without a phone number. This review never determines send eligibility.
export function reviewLeadPage<T extends Pick<Lead, 'mobile' | 'email' | 'company'>>(
  leads: T[],
  checks = { email: true, phone: true },
) {
  const counts = { email: 0, phone: 0, company: 0 }
  const rows = []
  for (const lead of leads) {
    const issues: QualityIssue[] = []
    if (checks.email && !lead.email?.trim()) issues.push('email')
    if (checks.phone && !leadPhoneHref(lead.mobile)) issues.push('phone')
    if (!lead.company?.trim()) issues.push('company')
    if (issues.length) {
      for (const issue of issues) counts[issue]++
      rows.push({ lead, issues })
    }
  }
  return { counts, rows }
}
