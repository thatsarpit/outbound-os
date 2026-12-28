import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/stores/auth-store'
import { cn } from '@/lib/utils'

export function ChannelWorkspace({ channel }: { channel: 'email' | 'whatsapp' }) {
  const canConfigure = useAuthStore((state) => state.hasCapability('page.settings'))
  const { isEnabled, loading, isError, refetch } = useWorkspaceChannels()
  const fromSetup = new URLSearchParams(useLocation().search).get('setup')
  const setupSearch =
    fromSetup === 'channels' || fromSetup === 'sources' ? `?setup=${fromSetup}` : ''
  if (!isEnabled(channel)) {
    if (loading) return <p role="status">Loading channels…</p>
    if (isError) return <button onClick={() => void refetch()}>Retry loading channels</button>
    return <Navigate replace to={'/integrations/all' + setupSearch} />
  }
  const base = `/integrations/${channel}`
  const configuration = channel === 'email' ? 'defaults' : 'configure'
  return (
    <div className="space-y-5">
      <nav aria-label={channel === 'email' ? 'Email sections' : 'WhatsApp sections'} className="flex flex-wrap gap-x-5 gap-y-2 border-b border-border">
        <NavLink
          end
          to={base + setupSearch}
          className={({ isActive }) =>
            cn(
              'border-b-2 pb-2 text-[13px]',
              isActive
                ? 'border-accent font-medium text-text-primary'
                : 'border-transparent text-text-secondary',
            )
          }
        >
          {channel === 'email' ? 'Accounts & inbox' : 'Accounts & health'}
        </NavLink>
        {canConfigure && (
          <NavLink
            to={`${base}/${configuration}${setupSearch}`}
            className={({ isActive }) =>
              cn(
                'border-b-2 pb-2 text-[13px]',
                isActive
                  ? 'border-accent font-medium text-text-primary'
                  : 'border-transparent text-text-secondary',
              )
            }
          >
            {channel === 'email' ? 'Sender defaults' : 'Delivery & credentials'}
          </NavLink>
        )}
      </nav>
      <Outlet />
    </div>
  )
}
