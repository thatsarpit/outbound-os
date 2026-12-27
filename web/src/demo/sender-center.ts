type Channel = 'email' | 'whatsapp'
const common = {
  revision: 'initial',
  paused: false,
  warmup: false,
  sharedRemaining: null,
  reason: null,
}
const senders = {
  email: [
    {
      ...common,
      id: 1,
      channel: 'email',
      name: 'sales@acme.example',
      provider: 'SMTP',
      dailyLimit: 50,
      dailyUsed: 24,
      hourlyLimit: 10,
      hourlyUsed: 3,
      accepted: 140,
      delivered: 135,
      bounced: 1,
      complaints: 0,
    },
    {
      ...common,
      id: 2,
      channel: 'email',
      name: 'exports@acme.example',
      provider: 'Brevo',
      dailyLimit: 20,
      dailyUsed: 5,
      hourlyLimit: 8,
      hourlyUsed: 1,
      accepted: 60,
      delivered: 52,
      bounced: 2,
      complaints: 1,
      warmup: true,
      sharedRemaining: 275,
      reason: 'Complaint rate reached 0.3%.',
    },
  ],
  whatsapp: [
    {
      ...common,
      id: 1,
      channel: 'whatsapp',
      name: 'Harbor Sales',
      provider: 'Meta',
      dailyLimit: 20,
      dailyUsed: 9,
      hourlyLimit: 4,
      hourlyUsed: 2,
      accepted: 62,
      delivered: 56,
      bounced: null,
      complaints: null,
    },
    {
      ...common,
      id: 2,
      channel: 'whatsapp',
      name: 'Exports team',
      provider: 'YCloud',
      dailyLimit: 30,
      dailyUsed: 0,
      hourlyLimit: 6,
      hourlyUsed: 0,
      accepted: 15,
      delivered: 13,
      bounced: null,
      complaints: null,
      paused: true,
    },
  ],
}
const orderRevisions = { email: 'initial', whatsapp: 'initial' }
let revision = 0
export function demoSenderCenter(path: string, init?: RequestInit) {
  const root = '/api/email/sender-center'
  if (path === root)
    return Response.json({
      available: true,
      timezone: 'Europe/London',
      workspacePaused: false,
      configuredOrder: {
        email: orderRevisions.email !== 'initial',
        whatsapp: orderRevisions.whatsapp !== 'initial',
      },
      orderRevisions,
      senders: [...senders.email, ...senders.whatsapp],
    })
  const match = path.match(/^\/api\/email\/sender-center\/(email|whatsapp)\/(order|\d+)$/)
  if (!match || init?.method !== 'PUT') return null
  const channel = match[1] as Channel
  const rows = senders[channel]
  const body = JSON.parse(String(init.body))
  const stale = () => Response.json({ error: 'Refresh and try again.' }, { status: 409 })
  if (match[2] === 'order') {
    if (
      body.revision !== orderRevisions[channel] ||
      !Array.isArray(body.ids) ||
      body.ids.length !== rows.length ||
      rows.some((r) => !body.ids.includes(r.id))
    )
      return stale()
    rows.sort((a, b) => body.ids.indexOf(a.id) - body.ids.indexOf(b.id))
    orderRevisions[channel] = String(++revision)
  } else {
    const item = rows.find((s) => s.id === Number(match[2]))
    if (!item || body.revision !== item.revision || typeof body.paused !== 'boolean') return stale()
    item.paused = body.paused
    item.revision = String(++revision)
  }
  return Response.json({ saved: true })
}
