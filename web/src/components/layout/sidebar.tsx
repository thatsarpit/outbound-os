import { Link, NavLink, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'
import { cn } from '@/lib/utils'
import { SUPPORT_URL } from '@/lib/branding'
import { NAVIGATION_GROUPS } from '@/lib/navigation'
import { CircleHelp, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { BrandMark } from './brand-mark'
import { DialogClose } from '@/components/ui/dialog'
import { useQuery } from '@tanstack/react-query'
import { systemApi } from '@/api/endpoints/system'

export function Sidebar({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const { hasCapability, dashboardScope, isManagerOrAbove } = useAuthStore()
  const canViewHealth = isManagerOrAbove()
  const { sidebarCollapsed, toggleSidebar } = useUIStore()
  const location = useLocation()
  const { data: health, isError: healthError } = useQuery({
    queryKey: ['system-health', dashboardScope],
    enabled: canViewHealth,
    queryFn: () => systemApi.getHealth(),
    refetchInterval: 60_000,
    staleTime: 30_000,
    meta: { silent: true },
  })
  const overall = canViewHealth && !healthError ? health?.health?.overall : null
  const failed = health?.health?.failedCount || 0
  const hasDeliveryIssues = health?.health?.issues.some(issue => issue.code === 'delivery_failed')
  const healthLabel = !canViewHealth
    ? 'Sales workspace'
    : healthError
      ? 'Status unavailable'
      : overall === 'ok'
        ? 'System healthy'
        : overall === 'down'
          ? 'System issue'
          : overall === 'degraded'
            ? hasDeliveryIssues && failed ? 'Delivery issues (' + failed.toLocaleString() + ' failed)' : 'Needs attention'
            : 'Checking system'

  const healthPath = hasCapability('page.settings') ? '/settings/channels'
    : hasDeliveryIssues ? '/delivery' : '/integrations'

  const isRail = sidebarCollapsed && !mobile

  return (
    <aside
      className={cn(
        'flex flex-col bg-surface',
        mobile
          ? 'h-full w-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
          : cn('fixed inset-y-0 left-0 z-40 hidden border-r border-border lg:flex',
              'transition-[width] duration-200 ease-out', isRail ? 'w-14' : 'w-60'),
      )}
    >
      {/* Brand */}
      <div
        className={cn(
          'flex h-12 shrink-0 items-center border-b border-border',
          isRail ? 'justify-center px-0' : 'gap-2.5 px-3',
        )}
      >
        <BrandMark className="h-6 w-6 shrink-0 text-text-primary" />
        {!isRail && (
          <>
            <span className="truncate text-sm font-semibold tracking-tight">Outbound OS</span>
            {mobile && (
              <DialogClose aria-label="Close navigation" className="ml-auto grid size-11 place-items-center rounded-md text-text-secondary hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-focus">
                <X className="h-4 w-4" aria-hidden="true" />
              </DialogClose>
            )}
          </>
        )}
      </div>

      {/* Navigation */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2 py-3">
        <div className="space-y-4">
          {NAVIGATION_GROUPS.map((group) => {
            const groupItems = group.items.filter((item) => hasCapability(item.capability))
            if (!groupItems.length) return null

            return (
              <div key={group.label}>
                {!isRail && (
                  <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-muted">
                    {group.label}
                  </p>
                )}
                <ul className="space-y-px">
                  {groupItems.map((item) => {
                    const Icon = item.icon
                    const preview = location.pathname.startsWith('/dev/shell')
                    const pathname = preview ? location.pathname.replace('/dev/shell', '') || '/overview' : location.pathname
                    const isActive = pathname.startsWith(item.to)

                    return (
                      <li key={item.to}>
                        <NavLink
                          to={preview ? `/dev/shell${item.to}` : item.to}
                          onClick={onNavigate}
                          aria-current={isActive ? 'page' : undefined}
                          className={cn(
                            'relative flex items-center rounded-md text-[13px] transition-colors',
                            mobile ? 'min-h-11' : 'h-8',
                            isRail ? 'justify-center px-0' : 'gap-2.5 px-2',
                            isActive
                              ? 'bg-surface-raised font-medium text-text-primary'
                              : 'font-normal text-text-secondary hover:bg-surface-raised hover:text-text-primary',
                          )}
                          title={isRail ? item.label : undefined}
                        >
                          {/* A 2px ink rule marks the active row — grouped nav
                              scans faster with a positional cue than colour alone. */}
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-full bg-accent"
                            />
                          )}
                          <Icon className="h-4 w-4 shrink-0" />
                          {!isRail && <span className="truncate">{item.label}</span>}
                        </NavLink>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </div>
      </nav>

      {/* Engine status + collapse */}
      <div
        className={cn(
          'flex h-11 shrink-0 items-center border-t border-border',
          isRail ? 'justify-center px-0' : 'gap-2 px-3',
        )}
      >
        {!isRail && (
          <span className="flex min-w-0 items-center gap-2 text-[11px] text-text-muted">
            <span
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                overall === 'ok'
                  ? 'bg-success'
                  : overall === 'down'
                    ? 'bg-danger'
                    : overall === 'degraded' || healthError
                      ? 'bg-warning'
                      : 'bg-text-muted',
              )}
            />
            <span className="leading-tight" title={healthLabel}>
              {canViewHealth ? (
                <Link to={healthPath} onClick={onNavigate} className="hover:underline">{healthLabel}</Link>
              ) : healthLabel}
            </span>
          </span>
        )}
        {!isRail && (healthError || overall === 'down' || overall === 'degraded') && (
          <a href={SUPPORT_URL} target="_blank" rel="noreferrer"
            aria-label="Get help with system status" title="Get help"
            className="shrink-0 rounded p-1 text-text-secondary hover:bg-surface-raised">
            <CircleHelp className="size-4" aria-hidden="true" />
          </a>
        )}
        {!mobile && (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            className={cn(
              'hidden rounded-md p-1.5 text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary lg:inline-flex',
              !isRail && 'ml-auto',
            )}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>
    </aside>
  )
}
