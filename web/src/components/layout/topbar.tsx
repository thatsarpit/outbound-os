import { WorkspaceSwitcher } from '@/components/auth/workspace-boundary'
import { Link, useLocation } from 'react-router-dom'
import { useAuthStore, usePrivateSalesAgent } from '@/stores/auth-store'
import { DialogTrigger } from '@/components/ui/dialog'
import { ROLE_EXPERIENCE } from '@/lib/role-shell'
import { cn } from '@/lib/utils'
import { Menu, LogOut, MessageCircleMore, ChevronDown, Info, Search, UserCog, Keyboard } from 'lucide-react'
import { NotificationCenter } from './notification-center'
import { ThemeToggle } from './theme-toggle'
import { SUPPORT_URL } from '@/lib/branding'
import { DemoBadge, IS_DEMO } from '@/demo/demo-chrome'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'

const PAGE_TITLES: Array<{ route: string; title: string }> = [
  { route: '/automation', title: 'Automation' },
  { route: '/overview', title: 'Overview' },
  { route: '/inbox', title: 'Inbox' },
  { route: '/leads', title: 'Leads' },
  { route: '/analytics', title: 'Analytics' },
  { route: '/pipeline', title: 'Pipeline' },
  { route: '/tasks', title: 'Tasks' },
  { route: '/delivery', title: 'Delivery review' },
  { route: '/orders', title: 'Orders' },
  { route: '/products', title: 'Products' },
  { route: '/customers', title: 'Customers' },
  { route: '/revenue', title: 'Revenue' },
  { route: '/setup', title: 'Setup' },
  { route: '/team', title: 'Team' },
  { route: '/activity', title: 'Activity' },
  { route: '/account', title: 'Account' },
  { route: '/campaigns', title: 'Campaigns' },
  { route: '/templates', title: 'Templates' },
  { route: '/import', title: 'Import' },
  { route: '/channels', title: 'Channels' },
  { route: '/integrations', title: 'Integrations' },
  { route: '/settings', title: 'Settings' },
]

function UserMenu({ onOpenShortcuts }: { onOpenShortcuts: () => void }) {
  const { pathname } = useLocation()
  const accountPath = pathname.startsWith('/dev/shell') ? '/dev/shell/account' : '/account'
  const { user, logout } = useAuthStore()
  const experience = ROLE_EXPERIENCE[user?.role || 'viewer']
  const name = user?.name || 'User'
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="flex h-8 items-center gap-2 rounded-md pl-1 pr-1.5 text-left transition-colors hover:bg-surface-raised"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-fg">
            {initials || 'U'}
          </span>
          <span className="hidden max-w-32 truncate text-xs font-medium text-text-primary lg:block">
            {name}
          </span>
          <ChevronDown className="hidden h-3.5 w-3.5 text-text-muted lg:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate text-text-primary">{name}</span>
          <span className="mt-0.5 block text-[11px] font-normal text-text-muted">
            {experience.label} &middot; {user?.email || 'Signed in'}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to={accountPath}>
            <UserCog className="h-3.5 w-3.5" />
            Account settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to={`${accountPath}#about`}>
            <Info className="h-3.5 w-3.5" />
            About Outbound OS
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={SUPPORT_URL} target="_blank" rel="noreferrer">
            <MessageCircleMore className="h-3.5 w-3.5" />
            Help &amp; support
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onOpenShortcuts}>
          <Keyboard className="h-3.5 w-3.5" />
          Keyboard shortcuts
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => logout()}>
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Topbar({ onOpenSearch, onOpenShortcuts }: { onOpenSearch: () => void; onOpenShortcuts: () => void }) {
  const privateSales = usePrivateSalesAgent()
  const location = useLocation()
  const pathname = location.pathname.replace(/^\/dev\/shell(?:\/|$)/, '/') || '/overview'
  const PageTitle = pathname === '/overview' || pathname === '/' ? 'span' : 'h1'
  const page = PAGE_TITLES.find((item) => (pathname === '/' ? '/overview' : pathname).startsWith(item.route))

  return (
    <header className="sticky top-0 z-30 flex min-h-12 pt-[env(safe-area-inset-top)] shrink-0 items-center gap-2 border-b border-border bg-surface px-3 sm:px-4">
      <DialogTrigger asChild>
        <button type="button" aria-label="Open navigation"
          className="-ml-1 grid size-11 shrink-0 place-items-center rounded-md text-text-secondary hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-focus lg:hidden">
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>
      </DialogTrigger>

      <PageTitle className="min-w-0 truncate text-sm font-semibold tracking-tight">
        {page?.title || 'Dashboard'}
      </PageTitle>

      <span aria-hidden="true" className="hidden h-4 w-px bg-border sm:block" />

      {IS_DEMO ? <DemoBadge /> : <div className="hidden sm:block"></div>}

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={onOpenSearch}
          className={cn(
            'flex h-7 items-center gap-2 rounded-md border border-border bg-surface px-2 text-xs text-text-muted transition-colors',
            'hover:bg-surface-raised hover:text-text-secondary',
          )}
          aria-label="Search leads, campaigns and pages"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Search</span>
          <kbd className="hidden rounded border border-border bg-surface-raised px-1 font-mono text-[10px] text-text-muted xl:inline">
            &#8984;K
          </kbd>
        </button>

        <WorkspaceSwitcher className="min-w-0 max-w-[22vw] sm:max-w-36 lg:max-w-52" />
        {!privateSales && <NotificationCenter />}
        <ThemeToggle className="h-8 w-8 border-0 bg-transparent" />
        <UserMenu onOpenShortcuts={onOpenShortcuts} />
      </div>
    </header>
  )
}
