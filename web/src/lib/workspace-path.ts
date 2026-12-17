// A document belongs to one workspace for its entire lifetime. The URL, not a
// shared cookie or local-storage key, keeps unrelated tabs and links scoped.
const match = typeof window === 'undefined'
  ? null
  : /^\/w\/([a-z][a-z0-9-]{0,39})(?:\/|$)/.exec(window.location.pathname)

export const workspaceId = match?.[1] ?? 'primary'
export const workspaceBase = match ? `/w/${workspaceId}` : ''
export const isWorkspacePath = typeof window !== 'undefined' && /^\/w(?:\/|$)/.test(window.location.pathname)
export const workspaceApiPath = (path: string) =>
  workspaceBase ? `/api/workspaces/${workspaceId}${path}` : `/api${path}`

const mobileWorkspaceTabs = new Set(['/m/inbox', '/m/tasks', '/m/leads', '/m/account'])

export function workspaceHome(id: string, mobile: boolean, currentPath = '') {
  const base = id === 'primary' ? '' : `/w/${id}`
  const mobilePath = mobileWorkspaceTabs.has(currentPath) ? currentPath : '/m/inbox'
  return base + (mobile ? mobilePath : '/')
}

/** Resolve a workspace-bound return destination from a sanitized app-relative path. */
export function workspaceReturnPath(id: string, mobile: boolean, returnPath?: string | null) {
  const base = id === 'primary' ? '' : `/w/${id}`
  if (
    returnPath &&
    returnPath.startsWith('/') &&
    !returnPath.startsWith('//') &&
    !/^\/w(?:\/|$)/.test(returnPath)
  ) {
    return base + returnPath
  }
  return workspaceHome(id, mobile)
}
