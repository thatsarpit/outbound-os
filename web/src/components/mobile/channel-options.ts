import type { InboxChannel } from '@/api/types'

// Apply the private sales role restriction after workspace settings, so a
// role can narrow a list of channels but never enable an additional one.
export function mobileChannels(connected: InboxChannel[], privateSales: boolean) {
  return privateSales
    ? connected.filter(id => id === 'whatsapp' || id === 'email')
    : connected
}

export function mobileReplyChannel(
  available: InboxChannel[],
  requested: string | null,
  history: readonly { channel: string }[],
): InboxChannel | null {
  const explicit = available.find(id => id === requested)
  if (explicit) return explicit
  for (let index = history.length - 1; index >= 0; index--) {
    const previous = available.find(id => id === history[index].channel)
    if (previous) return previous
  }
  return available[0] ?? null
}
