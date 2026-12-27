import type { WhatsAppCampaignRecipient } from '@/api/endpoints/campaigns'

const pageSize = 20

export function recipientReviewPage(
  eligible: readonly WhatsAppCampaignRecipient[],
  search: string,
  requestedPage: number,
  selectedId?: number,
) {
  const query = search.trim().toLowerCase()
  const digits = /^[+\d().\s-]+$/.test(query) ? query.replace(/\D/g, '') : ''
  const matches = query
    ? eligible.filter(({ name, country, mobile, id }) => {
        if (query.startsWith('#')) return query === '#' + id
        return (
          String(id) === query ||
          name?.toLowerCase().includes(query) ||
          country?.toLowerCase().includes(query) ||
          (digits && mobile?.replace(/\D/g, '').includes(digits))
        )
      })
    : eligible
  const pages = Math.max(1, Math.ceil(matches.length / pageSize))
  const page = Math.min(requestedPage, pages - 1)
  const pageRows = matches.slice(page * pageSize, (page + 1) * pageSize)
  const recipient = pageRows.find((row) => row.id === selectedId) ?? pageRows[0]
  return { page, pages, pageRows, recipient, count: matches.length }
}
