import type { Campaign } from '@/api/types'
import type { Report } from '@/components/campaigns/campaign-analytics'

export function sampleAnalytics(campaign: Campaign): Report {
  const total = {
    label: 'Campaign',
    attempted: campaign.sentCount,
    accepted: campaign.sentCount,
    delivered: campaign.delivery?.delivered ?? 0,
    failed: campaign.failedCount,
    unconfirmed: 0,
    replied: campaign.replyCount,
  }
  const email = campaign.channel === 'email'
  const active = total.accepted > 0
  const label = email ? 'Email' : 'WhatsApp'
  const single = (name: string) => (active ? [{ ...total, label: name }] : [])
  const day = campaign.startedAt
    ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London' }).format(
        new Date(campaign.startedAt),
      )
    : 'Unknown date'
  return {
    timezone: 'Europe/London',
    total,
    groups: {
      channel: single(label),
      sender: !active
        ? []
        : email
          ? single('Email #1 · Export sales')
          : [
              {
                label: 'WhatsApp #1 · Harbor Sales',
                attempted: 162,
                accepted: 162,
                delivered: 154,
                failed: 1,
                unconfirmed: 0,
                replied: 48,
              },
              {
                label: 'WhatsApp #2 · Harbor Exports',
                attempted: 126,
                accepted: 126,
                delivered: 116,
                failed: 1,
                unconfirmed: 0,
                replied: 26,
              },
            ],
      domain: email ? single('harbor.example') : [],
      variant: single('Variant A'),
      day: single(day),
    },
  }
}
