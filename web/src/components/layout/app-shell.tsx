import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useAuthStore } from '@/stores/auth-store'
import { ErrorBoundary } from '@/components/error-boundary'
import { SkeletonCard } from '@/components/ui/skeleton'
import { SystemHealthBanner } from './system-health-banner'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'
import { ShortcutsOverlay } from './shortcuts-overlay'
import { ToastContainer } from '@/components/ui/toast'
import { CommandPalette, useCommandPaletteHotkey } from '@/components/ui/command-palette'
import { useUIStore } from '@/stores/ui-store'
import { cn } from '@/lib/utils'
import { DemoWelcome, IS_DEMO } from '@/demo/demo-chrome'
import { shouldIgnoreShortcut } from '@/lib/keyboard-shortcuts'

/** `g` then a letter jumps between sections — the bindings the shortcuts
 *  overlay already advertises. useShortcuts only handles single keys plus
 *  modifiers, so the two-key sequence is tracked here. */
const NAV_SEQUENCES: Record<string, string> = {
  o: '/overview',
  i: '/inbox',
  l: '/leads',
  c: '/campaigns',
  p: '/pipeline',
  a: '/analytics',
}

function useNavSequences(blocked: boolean) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const hasCapability = useAuthStore((state) => state.hasCapability)
  const armed = useRef(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (blocked) return
    const reset = () => {
      armed.current = false
      window.clearTimeout(timer.current)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || shouldIgnoreShortcut(e)) {
        reset()
        return
      }
      const key = e.key.toLowerCase()

      if (armed.current) {
        reset()
        const route = NAV_SEQUENCES[key]
        if (route && hasCapability(`page.${route.slice(1)}`)) {
          e.preventDefault()
          navigate(pathname.startsWith('/dev/shell') ? `/dev/shell${route}` : route)
        }
        return
      }

      if (key === 'g') {
        armed.current = true
        // Forget the prefix if the second key never arrives.
        timer.current = window.setTimeout(reset, 1200)
      }
    }

    window.addEventListener('keydown', onKey)
    document.addEventListener('focusin', reset)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', reset)
      window.removeEventListener('blur', reset)
      reset()
    }
  }, [blocked, hasCapability, navigate, pathname])
}

export default function AppShell() {
  const { sidebarCollapsed, isMobileViewport, setIsMobileViewport } = useUIStore()
  const location = useLocation()
  const canSetUp = useAuthStore(
    (state) => state.user?.role === 'admin' && state.hasCapability('page.settings'),
  )
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false)

  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), [])
  useCommandPaletteHotkey(togglePalette, !paletteOpen && !shortcutsOpen && !mobileNavigationOpen)
  useNavSequences(paletteOpen || shortcutsOpen || mobileNavigationOpen)

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)')

    const syncViewport = (event?: MediaQueryList | MediaQueryListEvent) => {
      const matches = event?.matches ?? media.matches
      setIsMobileViewport(matches)
      if (!matches) setMobileNavigationOpen(false)
    }

    syncViewport(media)
    media.addEventListener('change', syncViewport)
    return () => media.removeEventListener('change', syncViewport)
  }, [setIsMobileViewport])

  const params = new URLSearchParams(location.search)
  const wantsDesktop = params.get('view') === 'desktop'
  const setupStep = params.get('setup')
  const showSetupReturn =
    canSetUp &&
    ((location.pathname.startsWith('/integrations/') &&
      (setupStep === 'channels' || setupStep === 'sources')) ||
      (location.pathname === '/import' && setupStep === 'sources') ||
      (setupStep === 'campaign' && (location.pathname.startsWith('/integrations/') ||
        ['/campaigns', '/leads', '/import'].includes(location.pathname))) ||
      (location.pathname === '/team' && setupStep === 'team'))
  useEffect(() => {
    try {
      if (wantsDesktop) sessionStorage.setItem('oos_full_dashboard', 'true')
    } catch {
      /* Use the explicit URL choice when storage is blocked. */
    }
  }, [wantsDesktop])
  return (
    <div className="min-h-screen bg-background">
      {/* Deliberately no decorative background. Six blurred orbs, a green
          gradient wash and a grid overlay used to sit behind live data; a data
          surface needs a calm, flat ground. */}
      <Sidebar />

      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-200 ease-out',
          sidebarCollapsed ? 'lg:pl-14' : 'lg:pl-60',
        )}
      >
        <Dialog open={mobileNavigationOpen} onOpenChange={setMobileNavigationOpen}>
          <Topbar onOpenSearch={togglePalette} onOpenShortcuts={() => setShortcutsOpen(true)} />
          <DialogContent aria-describedby={undefined} showClose={false}
            className="bottom-0 left-0 top-0 w-64 max-w-[85vw] translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 sm:w-64 lg:hidden">
            <DialogTitle className="sr-only">Main navigation</DialogTitle>
            <Sidebar mobile onNavigate={() => setMobileNavigationOpen(false)} />
          </DialogContent>
        </Dialog>

        <main className="flex-1">
          <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6">
            {/* App-wide health banner — visible only when a subsystem is down or
                degraded (AI/email/WhatsApp/DB). Surfaces silent failures. */}
            {isMobileViewport && location.pathname !== '/setup' && !showSetupReturn && (
              <Link
                to="/m/inbox"
                className="mb-4 inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm"
              >
                Open mobile sales workspace
              </Link>
            )}
            {showSetupReturn && (
              <Button asChild variant="secondary" size="sm" className="mb-4 min-h-10">
                <Link to={`/setup?step=${setupStep}`}>
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Back to setup
                </Link>
              </Button>
            )}
            <SystemHealthBanner />
            {/* Route-level error boundary. Keyed by pathname so a crash on one
                page (e.g. Campaigns) renders a recoverable inline error here
                instead of unmounting the whole app to a blank screen — and
                navigating to another route mounts a fresh boundary that clears
                the error automatically. */}
            <ErrorBoundary key={location.pathname}>
              <Suspense fallback={<div role="status" aria-label="Opening page"><SkeletonCard /></div>}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>

      <ToastContainer />
      {IS_DEMO && <DemoWelcome />}
      <ShortcutsOverlay open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  )
}
