// Dismiss a specific issue in one workspace. Escalations and newly affected
// senders or campaigns should still be visible during the seven-day window.
export function dismissalKey(workspace: string, user: string, issue: {
  area: string
  code?: string
  severity: string
  senderIds?: number[]
  campaignIds?: number[]
  sequenceCount?: number
}) {
  const ids = (values?: number[]) => [...(values ?? [])].sort((a, b) => a - b).join(',')
  return ['outbound:health:v1', workspace, user, issue.area, issue.code, issue.severity,
    ids(issue.senderIds), ids(issue.campaignIds), issue.sequenceCount].join(':')
}

export const dismissalDuration = 7 * 24 * 60 * 60 * 1000

export function dismissed(key: string, memory: Record<string, number>, now: number) {
  let until = memory[key]
  try { until ||= Number(localStorage.getItem(key)) } catch { /* Session only */ }
  return until > now && until <= now + dismissalDuration
}
