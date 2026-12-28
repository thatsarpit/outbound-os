import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { useAuthStore } from '@/stores/auth-store'
import { workspaceId } from '@/lib/workspace-path'

export type WorkspaceChannels = { enabled: string[]; connected: string[]; configured: boolean }

export function useWorkspaceChannels() {
  const scope = useAuthStore((state) => state.dashboardScope)
  const key = ['workspace-channels', workspaceId, scope] as const
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      if (scope === 'demo') {
        return {
          enabled: ['whatsapp', 'email', 'telegram', 'imessage'],
          connected: ['whatsapp', 'email', 'telegram', 'imessage'],
          configured: true,
        }
      }
      const data = await api.get<WorkspaceChannels>('/workspace/channels')
      if (!data || !Array.isArray(data.enabled) || !Array.isArray(data.connected)) {
        throw new Error('Unable to load workspace channels.')
      }
      return data
    },
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: 1,
    meta: { silent: true },
  })
  const { enabled = [], connected = [], configured = false } = query.data ?? {}
  return {
    enabled,
    connected,
    configured,
    key,
    loading: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
    isEnabled: (channel: string) => enabled.includes(channel.toLowerCase()),
    isConnected: (channel: string) =>
      enabled.includes(channel.toLowerCase()) && connected.includes(channel.toLowerCase()),
  }
}
