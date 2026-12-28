import type { Campaign, InboxChannel, InboxChannelHealth } from '@/api/types'

export function campaignChannels(connected: readonly string[], health: InboxChannelHealth | undefined): Campaign['channel'][] {
  const available = connected.filter((id): id is 'email' | 'whatsapp' | 'imessage' =>
    id === 'email' || id === 'imessage' ||
    (id === 'whatsapp' && (health?.whatsapp?.campaignReady ?? Number(health?.whatsapp?.status === 'ready')) > 0))
  return available.includes('email') && available.includes('whatsapp')
    ? [...available, 'both'] : available
}

export interface Recipient {
  email?: string | null
  mobile?: string | null
  waUserId?: string | null
  telegramPeer?: string | null
}

// Never route a composed reply to a different address merely because a provider
// dropped offline. Caller must bind the editor to the resolved channel.
export function replyChannels(connected: readonly string[], recipient: Recipient) {
  const phone = Boolean(recipient.mobile?.trim() && !recipient.mobile.startsWith('no-phone:'))
  return connected.filter((id): id is InboxChannel => {
    switch (id) {
      case 'email': return Boolean(recipient.email?.trim())
      case 'whatsapp': return phone || Boolean(recipient.waUserId?.trim())
      case 'telegram': return Boolean(recipient.telegramPeer?.trim())
      case 'imessage': return phone
      default: return false
    }
  })
}

export function pickReply(available: InboxChannel[], requested?: string | null): InboxChannel | null {
  return available.find(id => id === requested) ?? available[0] ?? null
}

// A receiving mailbox and a sending connection are separate. A verified
// sender can compose even when incoming replies still need configuration.
export function usableConnections(enabled: readonly string[], health?: InboxChannelHealth) {
  return enabled.filter((id): id is InboxChannel => {
    switch (id) {
      case 'email': return !!health?.email?.verified || health?.email?.status === 'ready'
      case 'whatsapp': return !!health?.whatsapp?.campaignReady || !!health?.whatsapp?.projectReady || health?.whatsapp?.status === 'ready'
      case 'imessage': return health?.imessage?.status === 'ready'
      case 'telegram': return health?.telegram?.status === 'ready'
      default: return false
    }
  })
}

// Fold old activity into Other so turning a channel off never rewrites totals.
export function groupChannelHistory<T extends Record<InboxChannel | 'other', number>>(
  day: T, enabled: readonly string[],
): T {
  const row = { ...day }
  for (const id of ['email', 'whatsapp', 'telegram', 'imessage'] as const) {
    if (enabled.includes(id)) continue
    row.other += row[id]
    row[id] = 0
  }
  return row
}
