import { appRoleFromOrgRole } from './clerk-role.ts'
import { workspaceHome } from './workspace-path.ts'

export interface ChooserWorkspace {
  id: string
  name: string
  organizationId: string
}

export interface OrganizationMembershipSummary {
  role: string
  organization: { id: string }
}

export type ChooserAction =
  | { action: 'wait' }
  | { action: 'redirect_login' }
  | { action: 'redirect_workspace'; destination: string; workspaceId: string }
  | { action: 'load_memberships' }
  | { action: 'error' }

/** Filter configured workspaces to those where the user holds an accepted app role. */
export function resolveEligibleWorkspaces<T extends ChooserWorkspace>(
  workspaces: readonly T[],
  memberships: readonly OrganizationMembershipSummary[],
): T[] {
  const eligible = new Set<string>()
  for (const membership of memberships) {
    if (appRoleFromOrgRole(membership.role)) {
      eligible.add(membership.organization.id)
    }
  }
  return workspaces.filter((workspace) => eligible.has(workspace.organizationId))
}

/** Resolve an already-active Clerk session to the workspace matching its active organization. */
export function resolveActiveSessionDestination({
  workspaces,
  activeOrganizationId,
  fallbackWorkspaceId,
  mobile,
}: {
  workspaces: readonly ChooserWorkspace[]
  activeOrganizationId?: string | null
  fallbackWorkspaceId?: string
  mobile: boolean
}): { action: 'redirect_workspace'; destination: string; workspaceId: string } | { action: 'error' } {
  const matched = activeOrganizationId
    ? workspaces.find((workspace) => workspace.organizationId === activeOrganizationId)
    : workspaces.find((workspace) => workspace.id === fallbackWorkspaceId)

  if (!matched) {
    return { action: 'error' }
  }
  return {
    action: 'redirect_workspace',
    destination: workspaceHome(matched.id, mobile),
    workspaceId: matched.id,
  }
}

/** Decide the next action for the hosted organization chooser without racing active transitions. */
export function resolveWorkspaceChooserAction({
  isLoaded,
  hasSession,
  hasUser,
  sessionStatus,
  currentTaskKey,
  activeOrganizationId,
  workspaces,
  fallbackWorkspaceId,
  mobile,
  opening,
}: {
  isLoaded: boolean
  hasSession: boolean
  hasUser: boolean
  sessionStatus?: string | null
  currentTaskKey?: string | null
  activeOrganizationId?: string | null
  workspaces: readonly ChooserWorkspace[]
  fallbackWorkspaceId?: string
  mobile: boolean
  opening: boolean
}): ChooserAction {
  if (!isLoaded) return { action: 'wait' }
  if (!hasSession) return { action: 'redirect_login' }
  if (opening) return { action: 'wait' }
  if (sessionStatus === 'active') {
    return resolveActiveSessionDestination({
      workspaces,
      activeOrganizationId,
      fallbackWorkspaceId,
      mobile,
    })
  }
  if (!hasUser || currentTaskKey !== 'choose-organization') {
    return { action: 'error' }
  }
  return { action: 'load_memberships' }
}
