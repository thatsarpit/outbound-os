export type Counts = {
  accepted: number
  delivered: number
  bounced: number
  complaints: number
  unsubscribed: number
}
export type Sender = Counts & { id: number; domain: string; email: string }

export function byDomain(senders: Sender[]) {
  const groups = new Map<string, Counts>()
  for (const sender of senders) {
    const total = groups.get(sender.domain) ?? {
      accepted: 0,
      delivered: 0,
      bounced: 0,
      complaints: 0,
      unsubscribed: 0,
    }
    for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += sender[key]
    groups.set(sender.domain, total)
  }
  return Array.from(groups, ([name, counts]) => ({ ...counts, name, id: name }))
}

export function alertsFor(row: Counts) {
  const alerts: string[] = []
  if (!row.accepted) return alerts
  if (row.bounced * 100 > row.accepted * 2) alerts.push('Bounces above 2%')
  if (row.complaints * 1000 >= row.accepted * 3) alerts.push('Complaints at or above 0.3%')
  return alerts
}

export function rate(count: number, accepted: number) {
  if (!accepted) return '—'
  if (count > 0 && count * 10000 < accepted) return '<0.01%'
  return ((100 * count) / accepted).toLocaleString(undefined, { maximumFractionDigits: 2 }) + '%'
}
