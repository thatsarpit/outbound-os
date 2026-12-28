import { demoSenderCenter } from './sender-center'
// Retained mail examples use fictional addresses and never contact a server.
const exampleFile = 'Sample specification for a wholesale enquiry. Demonstration data only.\n'
const attachment = {
  index: 0,
  filename: 'sample-specification.txt',
  contentType: 'text/plain',
  size: new TextEncoder().encode(exampleFile).length,
}
const examples = [
  {
    id: 801,
    provider: 'cloudflare',
    from: 'new-buyer@example.test',
    to: ['sales@example.test'],
    state: 'unmatched',
    reason: 'unknown_sender_address',
    receivedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
    canRetry: true,
    canAssign: true,
    hasOriginal: true,
  },
  {
    id: 802,
    provider: 'cloudflare',
    from: 'buyer@example.test',
    to: ['sales@example.test'],
    state: 'conflict',
    reason: 'message_id_content_conflict',
    receivedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    canRetry: true,
    canAssign: false,
    hasOriginal: true,
  },
]
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

const suppressions = [
  { id: 7, name: 'Demo contact', email: 'demo@invalid.example.test', emailOptOut: false, whatsappOptOut: false,
    status: null, verificationReason: 'null_mx' },
  {
    id: 1,
    name: 'Rohan Mehta',
    email: 'rohan@example.test',
    emailOptOut: false,
    whatsappOptOut: false,
    status: 'bounced',
  },
  {
    id: 2,
    name: 'Mina Park',
    email: 'mina@example.test',
    emailOptOut: true,
    whatsappOptOut: false,
    status: 'unsubscribed',
  },
  {
    id: 3,
    name: 'Leila Costa',
    email: 'leila@example.test',
    emailOptOut: false,
    whatsappOptOut: true,
    status: null,
  },
  {
    id: 4,
    name: 'Priya Nair',
    email: 'priya@example.test',
    emailOptOut: false,
    whatsappOptOut: false,
    status: null,
  },
  {
    id: 5,
    name: 'Theo James',
    email: 'theo@example.test',
    emailOptOut: true,
    whatsappOptOut: false,
    status: 'complained',
  },
  {
    id: 6,
    name: 'Dana Bell',
    email: 'dana@example.test',
    emailOptOut: false,
    whatsappOptOut: false,
    status: 'suppressed',
  },
]

const warmup = {
  enabled: false,
  initial: 5,
  increment: 5,
  ceiling: 25,
  startHour: 9,
  endHour: 17,
  restDays: [0, 6],
  startedAt: null,
}
export function handleEmailReceiptRequest(url: string, init?: RequestInit): Response | null {
  const path = new URL(url, location.origin)
  if (path.pathname.startsWith('/api/email/sender-center')) return demoSenderCenter(path.pathname, init)
  if (path.pathname === '/api/email/suppressions') {
    const filter = path.searchParams.get('filter') || 'blocked'
    const q = (path.searchParams.get('q') || '').trim().toLowerCase()
    const items = suppressions.filter(
      (row) =>
        (row.name.toLowerCase().includes(q) || row.email?.toLowerCase().includes(q)) &&
        (filter === 'all' ||
          filter === row.status ||
          (filter === 'verification' && row.verificationReason) ||
          (filter === 'opt-out' && row.emailOptOut) ||
          (filter === 'whatsapp' && row.whatsappOptOut) ||
          (filter === 'blocked' && (row.verificationReason || row.status || row.emailOptOut || row.whatsappOptOut))),
    )
    return json({ available: true, page: 1, pages: 1, total: items.length, items })
  }
  const suppression = path.pathname.match(/^\/api\/email\/suppressions\/(\d+)\/(preview|opt-out)$/)
  if (suppression) {
    const row = suppressions.find((item) => item.id === Number(suppression[1]))
    if (!row) return json({ error: 'Unknown sample contact.' }, 404)
    const token = 'sample-' + row.id
    if (suppression[2] === 'preview') return json({ email: row.email, count: 1, token })
    const body = JSON.parse(String(init?.body || '{}'))
    if (init?.method !== 'POST' || !body.confirm || body.token !== token)
      return json({ error: 'Review the sample again.' }, 409)
    row.emailOptOut = true
    if (row.status !== 'complained') row.status = 'unsubscribed'
    return json({ count: 1 })
  }
  if (path.pathname === '/api/email/warmup/1' && init?.method === 'PUT') {
    Object.assign(warmup, JSON.parse(String(init.body)), { startedAt: new Date().toISOString() })
    return json({ saved: true })
  }
  if (path.pathname === '/api/email/warmup')
    return json({
      available: true,
      timezone: 'Europe/London',
      senders: [
        {
          id: 1,
          email: 'sales@acme.example',
          dailyLimit: 50,
          sentToday: 24,
          limit: warmup.enabled ? Math.min(50, warmup.initial) : 50,
          reason: warmup.enabled && warmup.initial <= 24 ? 'Warmup limit reached today.' : null,
          plan: warmup,
        },
      ],
    })
  if (path.pathname === '/api/email/outcomes' && (init?.method || 'GET') === 'GET') {
    const days = path.searchParams.get('days') === '30' ? 30 : 7
    const month = days === 30
    const now = Date.now()
    return json({
      days,
      from: new Date(now - days * 86400000).toISOString(),
      to: new Date(now).toISOString(),
      unmatched: month ? 5 : 2,
      senders: [
        {
          id: 1,
          email: 'sales@acme.example',
          domain: 'acme.example',
          accepted: month ? 520 : 140,
          delivered: month ? 497 : 135,
          bounced: month ? 6 : 1,
          complaints: 0,
          unsubscribed: month ? 4 : 1,
        },
        {
          id: 2,
          email: 'exports@acme.example',
          domain: 'acme.example',
          accepted: month ? 240 : 60,
          delivered: month ? 208 : 52,
          bounced: month ? 8 : 2,
          complaints: 1,
          unsubscribed: month ? 3 : 0,
        },
      ],
    })
  }
  if (!/^\/api\/email\/receipts(?:\/|$)/.test(path.pathname)) return null
  if ((init?.method || 'GET').toUpperCase() !== 'GET')
    return json(
      { error: 'This is a read-only email review example. No customer records have changed.' },
      403,
    )
  if (path.pathname === '/api/email/receipts') {
    const state = path.searchParams.get('state') || 'attention'
    const items = examples.filter((receipt) => state === 'attention' || receipt.state === state)
    return json({
      items,
      total: items.length,
      page: 1,
      pages: items.length ? 1 : 0,
      receiverEnabled: true,
      counts: { unmatched: 1, conflict: 1 },
    })
  }
  const detail = path.pathname.match(/^\/api\/email\/receipts\/(\d+)(?:\/attachments\/(\d+))?$/)
  const receipt = examples.find((item) => item.id === Number(detail?.[1]))
  if (!detail || !receipt) return json({ error: 'Email receipt not found.' }, 404)
  if (detail[2] !== undefined)
    return detail[2] === '0'
      ? new Response(exampleFile, {
          headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
        })
      : json({ error: 'Email attachment not found.' }, 404)
  return json({
    subject: 'Specification and lead time enquiry',
    text: 'Hello,\n\nWe are looking for a supplier for the attached specification. Please confirm the minimum order quantity and current lead time.\n\nThank you,\nExample Buyer',
    items: [attachment],
  })
}
