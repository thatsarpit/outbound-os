import type { Lead } from '../api/types'

export const verdictLabels = {
  ready: 'Ready',
  invalid: 'Invalid',
  disposable: 'Disposable',
  role: 'Role account',
  catch_all: 'Catch-all',
  risky: 'Risky',
  unknown: 'Unknown',
  unchecked: 'Unchecked',
} as const

export type EmailVerdict = keyof typeof verdictLabels

export function verdictLabel(value: string | undefined) {
  if (!value) return verdictLabels.unchecked
  return Object.prototype.hasOwnProperty.call(verdictLabels, value)
    ? verdictLabels[value as EmailVerdict]
    : 'Unknown'
}

export function emailCheckSummary(lead: Pick<Lead, 'email' | 'emailVerification'>) {
  if (!lead.email?.trim()) return null
  const result = lead.emailVerification
  const score = result?.score
  return {
    label: verdictLabel(result?.status),
    reason: result?.reasonText || 'No current verification result.',
    score:
      typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100
        ? score
        : null,
  }
}

// When all is true the stored IDs are exclusions. Never submit them to a
// verification endpoint that takes only positive selections.
export function verificationSelection(
  selection: { all: boolean; ids: Set<number> },
  page: Pick<Lead, 'id' | 'email'>[],
  total: number,
) {
  if (selection.all && page.length !== total) return null
  const withoutEmail = new Set(page.filter((lead) => !lead.email?.trim()).map((lead) => lead.id))
  const ids = selection.all
    ? page.filter((lead) => !selection.ids.has(lead.id)).map((lead) => lead.id)
    : [...selection.ids]
  return ids.filter((id) => !withoutEmail.has(id))
}
