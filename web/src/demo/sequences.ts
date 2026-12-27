import type { SequenceDraft, SequencePlan } from '@/lib/sequences'

const initial: SequencePlan = {
  name: 'After a product enquiry',
  steps: [
    {
      channel: 'email',
      delayHours: 0,
      subject: 'Your {{product}} enquiry',
      subjectB: 'Options for {{company}}',
      body: 'Hi {{firstName}},\n\nThanks for asking about {{product}}. What quantity and delivery date would work for your team?',
      templateName: '',
      language: 'en',
    },
    {
      channel: 'whatsapp',
      delayHours: 48,
      subject: '',
      subjectB: '',
      templateName: 'enquiry_followup',
      language: 'en',
      body: 'Hi {{firstName}}, would you like a quote for {{product}}?',
    },
  ],
}

export function sequenceFixtures() {
  const date = new Date().toISOString()
  let next = 2
  const drafts: SequenceDraft[] = [
    { ...initial, id: 1, version: 1, createdAt: date, updatedAt: date },
  ]
  return (path: string, method: string, body: RequestInit['body']) => {
    const match = path.match(/^\/api\/sequences(?:\/(\d+))?$/)
    if (!match) return
    if (method === 'GET') return Response.json({ drafts })
    const { name, steps, version } = JSON.parse(String(body))
    const now = new Date().toISOString()
    if (method === 'POST') {
      const row = { name, steps, id: next++, version: 1, createdAt: now, updatedAt: now }
      drafts.unshift(row)
      return Response.json(row)
    }
    const index = drafts.findIndex((d) => d.id === Number(match[1]))
    if (index === -1 || drafts[index].version !== version)
      return Response.json({ error: 'Draft changed.' }, { status: 409 })
    if (method === 'DELETE') {
      drafts.splice(index, 1)
      return Response.json({ ok: true })
    }
    if (method !== 'PATCH') return Response.json({ error: 'Unsupported action' }, { status: 405 })
    const [previous] = drafts.splice(index, 1)
    const row = { ...previous, name, steps, updatedAt: now, version: version + 1 }
    drafts.unshift(row)
    return Response.json(row)
  }
}
