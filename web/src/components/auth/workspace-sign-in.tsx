import { useCallback, useEffect, useRef, useState } from 'react'
import { useClerk, useSession } from '@clerk/react'
import { Button } from '@/components/ui/button'
import { workspaceHome, workspaceId } from '@/lib/workspace-path'
import {
  resolveEligibleWorkspaces,
  resolveWorkspaceChooserAction,
  type OrganizationMembershipSummary,
} from '@/lib/workspace-sign-in'
import { type SignInWorkspace } from '@/lib/auth-config'

export const workspaceSignInPath = '/session-tasks/choose-organization'

export function WorkspaceSignIn({ workspaces }: { workspaces: SignInWorkspace[] }) {
  const clerk = useClerk()
  const { isLoaded, session } = useSession()
  const currentSession = session ?? clerk.session
  const user = currentSession?.user
  const [choices, setChoices] = useState<SignInWorkspace[]>()
  const [error, setError] = useState(false)
  const [opening, setOpening] = useState(false)
  const openingRef = useRef(false)

  const openWorkspace = useCallback(async (workspace: SignInWorkspace) => {
    if (!currentSession) return
    openingRef.current = true
    setOpening(true)
    setError(false)
    try {
      await clerk.setActive({
        session: currentSession.id,
        organization: workspace.organizationId,
        navigate: async ({ decorateUrl }) => {
          const mobile = window.matchMedia('(max-width: 1023px)').matches
          window.location.replace(decorateUrl(workspaceHome(workspace.id, mobile)))
        },
      })
    } catch {
      openingRef.current = false
      setError(true)
      setOpening(false)
    }
  }, [clerk, currentSession])

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 1023px)').matches
    const activeOrganizationId =
      currentSession?.lastActiveOrganizationId ?? clerk.organization?.id ?? null
    const decision = resolveWorkspaceChooserAction({
      isLoaded,
      hasSession: Boolean(currentSession),
      hasUser: Boolean(user),
      sessionStatus: currentSession?.status,
      currentTaskKey: currentSession?.currentTask?.key,
      activeOrganizationId,
      workspaces,
      fallbackWorkspaceId: workspaceId,
      mobile,
      opening: openingRef.current,
    })

    if (decision.action === 'wait') return
    if (decision.action === 'redirect_login') {
      window.location.replace('/login')
      return
    }
    if (decision.action === 'redirect_workspace') {
      window.location.replace(decision.destination)
      return
    }
    if (decision.action === 'error') {
      setError(true)
      return
    }

    let cancelled = false
    void (async () => {
      try {
        const memberships: OrganizationMembershipSummary[] = []
        let page = 1
        while (true) {
          const { data, total_count } = await user!.getOrganizationMemberships({ pageSize: 100, initialPage: page })
          memberships.push(...data)
          if (!data.length || page * 100 >= total_count) break
          page++
        }
        const available = resolveEligibleWorkspaces(workspaces, memberships)
        if (cancelled) return
        setChoices(available)
        if (available.length === 1) await openWorkspace(available[0])
      } catch {
        if (!cancelled) {
          openingRef.current = false
          setError(true)
          setOpening(false)
        }
      }
    })()
    return () => { cancelled = true }
  }, [clerk.organization?.id, currentSession, isLoaded, openWorkspace, user, workspaces])

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-text-primary">
      <section className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-surface p-6">
        <h1 className="text-lg font-semibold">Workspace access</h1>
        {error ? (
          <p role="alert" className="text-sm text-danger">Could not open your workspace. Try again.</p>
        ) : opening || !choices ? (
          <p role="status" className="text-sm text-text-secondary">Opening your workspace…</p>
        ) : !choices.length && (
          <p className="text-sm text-text-secondary">
            This Google account has no workspace access here. Sign in with the email your workspace admin added.
          </p>
        )}
        {!opening && choices?.map(workspace => (
          <Button key={workspace.id} variant="secondary" className="w-full justify-start"
            onClick={() => void openWorkspace(workspace)}>{workspace.name}</Button>
        ))}
        {error && !choices && <Button onClick={() => window.location.reload()}>Try again</Button>}
        <Button variant="ghost" onClick={() => void clerk.signOut({ redirectUrl: '/login' })}>
          Use a different account
        </Button>
      </section>
    </main>
  )
}
