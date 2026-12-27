/** A scheduled review must never fall back to an immediate start. */
export function campaignTiming(canStart: boolean, canSchedule: boolean, later: boolean) {
  const schedule = canSchedule && (later || !canStart)
  return { schedule, immediate: canStart && !schedule }
}

export function campaignClock(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone,
  }).format(date)
}
