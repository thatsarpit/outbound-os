/** Resume only internal app-relative dashboard paths; never allow open redirects or cross-workspace jumps. */
export function loginReturnPath(
  from: { pathname?: string; search?: string } | undefined,
): string | null {
  const pathname = from?.pathname
  if (
    !pathname ||
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    [...pathname].some((character) => character.charCodeAt(0) <= 32 || character === '\\') ||
    pathname === '/login' ||
    /^\/w(?:\/|$)/.test(pathname) ||
    /^\/session-tasks(?:\/|$)/.test(pathname)
  )
    return null
  return `${pathname}${from?.search?.startsWith('?') ? from.search : ''}`
}
