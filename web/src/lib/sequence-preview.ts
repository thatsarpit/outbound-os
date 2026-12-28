import type { SequenceStep } from '@/lib/sequences'

export const previewFields = {
  firstName: 'First name',
  name: 'Full name',
  company: 'Company',
  country: 'Country',
  product: 'Product',
}

export type PreviewLead = Record<keyof typeof previewFields, string>

export function formatPreviewDelay(hours: number) {
  if (!Number.isFinite(hours) || hours < 0) return 'Check delay'
  const days = Math.floor(hours / 24)
  const remainder = hours % 24
  if (!days) return `${hours}h`
  return remainder ? `${days}d ${remainder}h` : `${days}d`
}

export function previewSequence(steps: SequenceStep[], lead: PreviewLead) {
  let offsetHours = 0
  return steps.map((step) => {
    offsetHours += step.delayHours >= 0 && Number.isFinite(step.delayHours) ? step.delayHours : NaN
    const missing = new Set<string>()
    const render = (text: string) =>
      text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (token, field: string) => {
        const key = field.trim()
        const value =
          Object.prototype.hasOwnProperty.call(previewFields, key) &&
          lead[key as keyof PreviewLead]?.trim()
        if (value) return value
        missing.add(key || token)
        return token
      })
    return {
      offsetHours,
      subject: step.channel === 'email' ? render(step.subject) : '',
      subjectB: step.channel === 'email' ? render(step.subjectB) : '',
      body: render(step.body),
      missing: [...missing],
    }
  })
}
