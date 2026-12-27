import type { ConversationChannel, InboxChannelHealth } from '@/api/types'

export function channelSummary(health: InboxChannelHealth, order: ConversationChannel[]) {
  const rows = order.flatMap((id) => {
    const item = health[id]
    if (!item) return []
    const state: typeof item.status | 'unused' =
      item.status === 'offline' && item.total === 0 ? 'unused' : item.status
    return [{ id, item, state }]
  })
  const rank = { offline: 0, limited: 1, ready: 2, unused: 3 }
  rows.sort((a, b) => rank[a.state] - rank[b.state])
  return { rows, ready: rows.filter((row) => row.state === 'ready').length }
}
