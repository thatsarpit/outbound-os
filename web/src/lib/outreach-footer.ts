/** Keep recipient-specific link material out of the preview and query cache. */
export function outreachFooterPreview(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const { automatic, postal, oneClick, manualLink } = value as Record<string, unknown>
  if (
    typeof automatic !== 'boolean' ||
    typeof oneClick !== 'boolean' ||
    typeof manualLink !== 'boolean' ||
    (postal !== null && typeof postal !== 'string')
  ) {
    return null
  }
  if (!automatic || !postal?.trim() || !(oneClick || manualLink)) {
    return { mode: 'manual' as const }
  }
  return { mode: oneClick ? ('one-click' as const) : ('link' as const), postal: postal.trim() }
}
