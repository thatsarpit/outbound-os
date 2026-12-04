import { apiFetchBlob } from '@/api/client'
import type { BulkLeadSelection } from '@/api/endpoints/leads'

export async function downloadLeadsCsv(selection?: BulkLeadSelection) {
  const file = selection
    ? await apiFetchBlob('/leads/export', undefined, { selection })
    : await apiFetchBlob('/export/csv')
  if (!file.type.startsWith('text/csv') || !file.size) {
    throw new Error('The server did not return a CSV. Refresh the page and try again.')
  }
  const href = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = href
  link.download = 'outbound-os-leads.csv'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 10_000)
}
