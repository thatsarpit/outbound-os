import { useDashboardNotifications } from '@/hooks/use-dashboard-notifications'
import { Fragment, Suspense, lazy, useEffect, useSyncExternalStore } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { workspaceBase } from '@/lib/workspace-path'
import { queryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'
import { MobileShell } from '@/components/mobile/mobile-shell'
import { getFirstAccessibleRoute, resolveCapabilityForPath } from '@/lib/role-shell'
import { ChannelWorkspace } from '@/components/integrations/channel-workspace'
import { TooltipProvider } from '@/components/ui'
import { onboardingStatusQuery } from '@/api/endpoints/onboarding'

const loadMobileInbox = () => import('@/pages/mobile/inbox')
const loadMobileLeads = () => import('@/pages/mobile/leads')
const loadMobileTasks = () => import('@/pages/mobile/tasks')
const loadAccount = () => import('@/pages/account')
const MobileInboxPage = lazy(loadMobileInbox)
const MobileLeadsPage = lazy(loadMobileLeads)
const MobileTasksPage = lazy(loadMobileTasks)
const MobileInstallPage = lazy(() => import('@/pages/mobile/install'))
const AppShell = lazy(() => import('@/components/layout/app-shell'))

/* ── Page imports ── */
const LoginPage = lazy(() => import('@/pages/login'))
const DeliveryReviewPage = lazy(() => import('@/pages/delivery-review'))
const SetupPage = lazy(() => import('@/pages/setup'))
const IntegrationCataloguePage = lazy(() => import('@/pages/integrations/catalogue'))
const OverviewPage = lazy(() => import('@/pages/overview'))
const AutomationPage = lazy(() => import('@/pages/automation'))
const IMessageIntegrationPage = lazy(() => import('@/pages/integrations/imessage'))
const InboxPage = lazy(() => import('@/pages/inbox'))
const LeadsPage = lazy(() => import('@/pages/leads'))
const CommerceSettingsPage = lazy(() => import('@/pages/settings/commerce'))
const OrdersPage = lazy(() => import('@/pages/orders'))
const ProductsPage = lazy(() => import('@/pages/products'))
const CustomersPage = lazy(() => import('@/pages/customers'))
const RevenuePage = lazy(() => import('@/pages/revenue'))
const AnalyticsPage = lazy(() => import('@/pages/analytics'))
const PipelinePage = lazy(() => import('@/pages/pipeline'))
const TasksPage = lazy(() => import('@/pages/tasks'))
const TeamPage = lazy(() => import('@/pages/team'))
const ActivityPage = lazy(() => import('@/pages/activity'))
const NotFoundPage = lazy(() => import('@/pages/not-found'))
const AccountPage = lazy(loadAccount)
const CampaignsPage = lazy(() => import('@/pages/campaigns'))
const TemplatesPage = lazy(() => import('@/pages/templates'))
const ImportPage = lazy(() => import('@/pages/import'))
const IntegrationsLayout = lazy(() => import('@/pages/integrations/integrations-layout'))
const WhatsAppIntegrationPage = lazy(() => import('@/pages/integrations/whatsapp'))
const EmailIntegrationPage = lazy(() => import('@/pages/integrations/email'))
const TelegramIntegrationPage = lazy(() => import('@/pages/integrations/telegram'))
const WebsiteChatIntegrationPage = lazy(() => import('@/pages/integrations/website-chat'))
const WebhooksIntegrationPage = lazy(() => import('@/pages/integrations/webhooks'))
const SheetsIntegrationPage = lazy(() => import('@/pages/integrations/sheets'))
const McpIntegrationPage = lazy(() => import('@/pages/integrations/mcp'))
const McpAuthorizePage = lazy(() => import('@/pages/integrations/mcp-authorize'))
const SettingsLayout = lazy(() => import('@/pages/settings/settings-layout'))
const WorkspaceSettingsPage = lazy(() => import('@/pages/settings/workspace'))
const WhatsAppSettingsPage = lazy(() => import('@/pages/settings/whatsapp'))
const EmailSettingsPage = lazy(() => import('@/pages/settings/email'))
// Dev-only: design-system showcase and the sample-data shell. The imports sit
// behind `import.meta.env.DEV` as well as the routes, so production and demo
// builds do not even emit their chunks.
const DevUiPage = import.meta.env.DEV ? lazy(() => import('@/pages/dev-ui')) : () => null
const DevShellPage = import.meta.env.DEV ? lazy(() => import('@/pages/dev-shell')) : () => null

const mobileRoutes: Record<string, string> = {
  '/overview': '/m/inbox',
  '/inbox': '/m/inbox',
  '/leads': '/m/leads',
  '/tasks': '/m/tasks',
  '/account': '/m/account',
}

const mobileViewport = window.matchMedia('(max-width: 1023px)')
const readMobileViewport = () => mobileViewport.matches
const subscribeMobileViewport = (listener: () => void) => {
  mobileViewport.addEventListener('change', listener)
  return () => mobileViewport.removeEventListener('change', listener)
}

function mobileEntry(path: string, search: string, isMobile: boolean) {
  if (!isMobile) return undefined
  if (new URLSearchParams(search).get('view') === 'desktop') return undefined
  try {
    if (sessionStorage.getItem('oos_full_dashboard') === 'true') return undefined
  } catch {
    // Use the viewport and explicit URL choice when storage is blocked.
  }
  return mobileRoutes[path]
}

// Download the likely mobile landing page while auth and workspace lookup
// are pending. This starts no authenticated requests.
const path = (window.location.pathname.slice(workspaceBase.length) || '/').replace(/\/$/, '') || '/'
const entry = mobileEntry(path === '/' ? '/overview' : path, window.location.search, readMobileViewport()) ?? path
const loadEntry = {
  '/m': loadMobileInbox,
  '/m/inbox': loadMobileInbox,
  '/m/tasks': loadMobileTasks,
  '/m/leads': loadMobileLeads,
  '/m/account': loadAccount,
}[entry]
if (loadEntry) void loadEntry().catch(() => {})

const SETUP_PROMPT_KEY = 'outboundos_setup_prompted'

function DashboardEntry() {
  const { pathname, search } = useLocation()
  const isMobile = useSyncExternalStore(subscribeMobileViewport, readMobileViewport)
  const canSetUp = useAuthStore(
    state => state.user?.role === 'admin' && state.hasCapability('page.settings'),
  )
  let checkSetup = false
  try {
    checkSetup = canSetUp && pathname === '/overview' && sessionStorage.getItem(SETUP_PROMPT_KEY) !== '1'
  } catch {
    // The setup page is still available from Workspace settings.
  }
  const onboarding = useQuery({ ...onboardingStatusQuery, enabled: checkSetup })
  const status = onboarding.data
  const openSetup =
    checkSetup && !onboarding.isError && status && !status.complete && !status.dismissed &&
    (!status.steps.profile || (!status.steps.channel && !status.steps.leadSource && status.counts.users === 1))
  useEffect(() => {
    if (!canSetUp || pathname !== '/setup') return
    try {
      sessionStorage.setItem(SETUP_PROMPT_KEY, '1')
    } catch {
      // Storage can be blocked.
    }
  }, [canSetUp, pathname])
  if (openSetup) return <Navigate to="/setup" replace />
  if (checkSetup && onboarding.isPending && onboarding.fetchStatus !== 'paused') return null
  const mobile = mobileEntry(pathname, search, isMobile)
  if (mobile) return <Navigate to={mobile + search} replace />
  return <AppShell />
}

/* ── Auth guard ── */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, hasCapability, user, dashboardScope } = useAuthStore()
  const location = useLocation()

  if (isLoading) return null
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }
  const requiredCapability = resolveCapabilityForPath(location.pathname)
  if (requiredCapability && !hasCapability(requiredCapability)) {
    return <Navigate to={getFirstAccessibleRoute(user?.role, hasCapability)} replace />
  }
  return (
    <Fragment key={dashboardScope}>
      {children}
    </Fragment>
  )
}

function RoleHomeRoute() {
  const { hasCapability, user } = useAuthStore()
  const { search } = useLocation()
  const home = getFirstAccessibleRoute(user?.role, hasCapability)
  return <Navigate to={home + search} replace />
}

/* ── Auth initializer ── */
function AuthInit({ children }: { children: React.ReactNode }) {
  useDashboardNotifications()
  const { checkAuth } = useAuthStore()

  useEffect(() => {
    checkAuth()
  }, [checkAuth])

  return <>{children}</>
}

/* ── App Root ── */

/**
 * Page routes rendered by BOTH the real app and the dev shell.
 *
 * These used to be written out twice. They drifted: Orders, Customers and
 * Revenue were added to the dev-shell copy only, so those pages worked in the
 * preview and 404'd in production — and because the preview was where they
 * were tested, the gap did not show up. One list, rendered in both places, is
 * what stops that happening again.
 */
const PAGE_ROUTES: Array<{ path: string; element: React.ReactNode }> = [
  { path: 'overview', element: <OverviewPage /> },
  { path: 'automation', element: <AutomationPage /> },
  { path: 'inbox', element: <InboxPage /> },
  { path: 'leads', element: <LeadsPage /> },
  { path: 'orders', element: <OrdersPage /> },
  { path: 'products', element: <ProductsPage /> },
  { path: 'customers', element: <CustomersPage /> },
  { path: 'revenue', element: <RevenuePage /> },
  { path: 'pipeline', element: <PipelinePage /> },
  { path: 'tasks', element: <TasksPage /> },
  { path: 'analytics', element: <AnalyticsPage /> },
  { path: 'campaigns', element: <CampaignsPage /> },
  { path: 'templates', element: <TemplatesPage /> },
  { path: 'import', element: <ImportPage /> },
  { path: 'team', element: <TeamPage /> },
  { path: 'activity', element: <ActivityPage /> },
  { path: 'account', element: <AccountPage /> },
  { path: 'setup', element: <SetupPage /> },
  { path: 'delivery', element: <DeliveryReviewPage /> },
]

const pageRoutes = () =>
  PAGE_ROUTES.map((r) => <Route key={r.path} path={r.path} element={r.element} />)

function PrimaryChannel({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  if (!workspaceBase) return children
  if (pathname.includes("/integrations/whatsapp")) return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-5 text-sm">
      <h2 className="font-semibold">Connect WhatsApp</h2>
      <p>Your operator needs a dedicated callback for this workspace. Have your provider and phone number ID ready. Keep tokens private.</p>
      <a className="mr-4 underline" href="mailto:hello@outboundos.space?subject=WhatsApp%20workspace%20connection">Request connection</a>
      <a className="underline" href="https://outboundos.space/docs/whatsapp-cloud-api">Setup guide</a>
    </section>
  )
  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-5">
      <h2 className="text-base font-semibold">Channel setup</h2>
      <p className="text-sm text-text-secondary">This workspace supports CSV imports and website enquiries. Channel connections need a dedicated provider callback for this workspace.</p>
    </section>
  )
}

const configurationRoutes = () => (
  <>
    <Route path="integrations" element={<IntegrationsLayout />}>
      <Route index element={<Navigate to="all" replace />} />
      <Route path="all" element={<IntegrationCataloguePage />} />
      <Route path="whatsapp" element={<PrimaryChannel><ChannelWorkspace channel="whatsapp" /></PrimaryChannel>}>
        <Route index element={<WhatsAppIntegrationPage />} />
        <Route path="configure" element={<WhatsAppSettingsPage />} />
      </Route>
      <Route path="email" element={<ChannelWorkspace channel="email" />}>
        <Route index element={<EmailIntegrationPage />} />
        <Route path="defaults" element={<EmailSettingsPage />} />
      </Route>
      <Route path="imessage" element={<PrimaryChannel><IMessageIntegrationPage /></PrimaryChannel>} />
      <Route path="telegram" element={<PrimaryChannel><TelegramIntegrationPage /></PrimaryChannel>} />
      <Route path="website-chat" element={<PrimaryChannel><WebsiteChatIntegrationPage /></PrimaryChannel>} />
      <Route path="webhooks" element={<WebhooksIntegrationPage />} />
      <Route path="sheets" element={<SheetsIntegrationPage />} />
      <Route path="mcp" element={<McpIntegrationPage />} />
      <Route path="mcp/authorize" element={<McpAuthorizePage />} />
    </Route>
    <Route path="channels" element={<Navigate to="/integrations" replace />} />
    <Route path="settings" element={<SettingsLayout />}>
      <Route index element={<Navigate to="workspace" replace />} />
      <Route path="workspace" element={<WorkspaceSettingsPage />} />
      <Route path="commerce" element={<CommerceSettingsPage />} />
      <Route path="whatsapp" element={<Navigate to="/integrations/whatsapp/configure" replace />} />
      <Route path="email" element={<Navigate to="/integrations/email/defaults" replace />} />
      <Route path="imessage" element={<Navigate to="/integrations/imessage" replace />} />
    </Route>
  </>
)

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <BrowserRouter basename={workspaceBase || undefined}>
          <AuthInit>
            <Suspense fallback={null}>
              <Routes>
                {/* Public */}
                <Route path="/login" element={<LoginPage />} />
                {/* Invitation acceptance is now Clerk's own hosted flow — the
                    invitation email links to Clerk's domain, not this app. */}

                {/* Dev-only: design-system showcase */}
                {import.meta.env.DEV && <Route path="/dev/ui" element={<DevUiPage />} />}

                {/* Dev-only: the real app shell, seeded with fixture data so the
                    chrome can be reviewed without a backend or a login. */}
                {import.meta.env.DEV && (
                  <Route path="/dev/shell" element={<DevShellPage />}>
                    <Route index element={<OverviewPage />} />
                    <Route path="ui" element={<DevUiPage />} />
                    {configurationRoutes()}
                    {pageRoutes()}
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                )}

                <Route
                  path="/m"
                  element={
                    <RequireAuth>
                      <MobileShell />
                    </RequireAuth>
                  }
                >
                  <Route index element={<Navigate to="inbox" replace />} />
                  <Route path="inbox" element={<MobileInboxPage />} />
                  <Route path="delivery" element={<DeliveryReviewPage />} />
                  <Route path="tasks" element={<MobileTasksPage />} />
                  <Route path="leads" element={<MobileLeadsPage />} />
                  <Route path="install" element={<MobileInstallPage />} />
                  <Route path="account" element={<AccountPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
                {/* Protected */}
                <Route index element={<RequireAuth><RoleHomeRoute /></RequireAuth>} />
                <Route
                  element={
                    <RequireAuth>
                      <DashboardEntry />
                    </RequireAuth>
                  }
                >
                  {pageRoutes()}
                  {configurationRoutes()}

                  {/* Anything else under the shell is a real not-found page, not a
                      silent redirect that hides the broken link. */}
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </Suspense>
          </AuthInit>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  )
}
