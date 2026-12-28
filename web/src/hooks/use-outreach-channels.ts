import { useAuthStore } from '@/stores/auth-store'
import { useQuery } from '@tanstack/react-query'
import { CHANNEL_ORDER } from '@/lib/channels'
import { inboxApi } from '@/api/endpoints/inbox'
import { useWorkspaceChannels } from './use-workspace-channels'
import { campaignChannels, usableConnections } from '@/lib/outreach-channels'

export function useOutreachChannels() {
  const scope = useAuthStore(s => s.dashboardScope)
  const workspace = useWorkspaceChannels()
  const query = useQuery({
    queryKey: ['inbox-channel-health', scope],
    queryFn: async () => {
      const health = await inboxApi.channelHealth()
      if (!health) throw new Error('Channel health returned no data')
      return health
    },
    refetchInterval: 30_000,
    staleTime: 15_000,
  })
  const health = query.data
  // Demo fixtures don't have live provider counters.
  const connected = scope === 'demo' && health
    ? CHANNEL_ORDER.filter(id => workspace.isConnected(id))
    : usableConnections(workspace.enabled, health)
  const campaigns = campaignChannels(connected, health)
  return { ...workspace, connected, campaigns, health, loading: workspace.loading || query.isLoading, error: query.isError || workspace.isError }
}
