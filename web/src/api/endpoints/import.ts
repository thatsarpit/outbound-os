import { api } from '../client'

export interface ImportBatch {
  id: number
  filename: string
  totalRows: number
  imported: number
  duplicates: number
  failed: number
  status: 'processing' | 'completed' | 'failed'
  createdAt: string
}

export interface ImportResult {
  success: boolean
  imported: number
  skipped: number
  failed: number
  errors?: string[]
  totalInDb?: number
  batchId?: number
}

export interface CsvPreview extends ImportResult {
  reviewToken: string
  columnMapping: Record<string, string>
  totalRows: number
  rowIssues: Array<{ record: number; reason: string }>
}

export const importApi = {
  listBatches: () => api.get<ImportBatch[]>('/import/batches'),

  previewCsv: (file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('preview', '1')
    return api.upload<CsvPreview>('/import/csv', formData)
  },

  uploadCsv: (file: File, reviewToken: string) => {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('reviewToken', reviewToken)
    return api.upload<ImportResult>('/import/csv', formData)
  },

  downloadTemplate: () => {
    const headers = [
      'name',
      'mobile',
      'email',
      'company',
      'country',
      'product',
      'quantity',
      'brand',
      'source',
    ]
    const sample = [
      'Rajesh Kumar',
      '919876543210',
      'rajesh@example.com',
      'Kumar Traders',
      'India',
      'Stainless hex bolts M8',
      '10000 pieces',
      'Acme',
      'manual',
    ]
    const csv = `${headers.join(',')}\n${sample.join(',')}\n`
    return new Blob([csv], { type: 'text/csv' })
  },
}
