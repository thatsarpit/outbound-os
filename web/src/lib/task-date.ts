import type { TaskDueFilter } from '@/api/endpoints/tasks'

export const DUE_FILTERS: Array<{ value: TaskDueFilter | ''; label: string }> = [
  { value: '', label: 'Any due date' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'unscheduled', label: 'No due date' },
]

export function pendingTaskDueFilter(params: URLSearchParams): TaskDueFilter | undefined {
  if (params.get('show') === 'all') return undefined
  const value = params.get('due')
  return DUE_FILTERS.find((item) => item.value === value)?.value || undefined
}

/** Format an instant for datetime-local without substituting the browser's zone. */
export function taskDateInput(value: string | null, timeZone: string): string {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) throw new Error('This task has an invalid due date.')
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date)
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`
}

export function taskDueLabel(value: string | null, timeZone: string): string {
  if (!value) return 'No due date'
  return new Date(value).toLocaleString(undefined, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

export function taskDuePreset(
  preset: 'hour' | 'tomorrow' | 'monday',
  timeZone: string,
  now = new Date(),
): string {
  if (preset === 'hour') {
    return taskDateInput(new Date(now.getTime() + 3_600_000).toISOString(), timeZone)
  }
  // Use UTC only for calendar arithmetic on the workspace's local date.
  const today = taskDateInput(now.toISOString(), timeZone).slice(0, 10)
  const day = new Date(`${today}T00:00:00Z`)
  const daysAhead = preset === 'tomorrow' ? 1 : 8 - (day.getUTCDay() || 7)
  day.setUTCDate(day.getUTCDate() + daysAhead)
  return `${day.toISOString().slice(0, 10)}T09:00`
}
