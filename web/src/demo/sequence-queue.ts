import { previewSequence } from '@/lib/sequence-preview'
import type { Entry, Recipient, SequenceDraft } from '@/lib/sequences'

type Sample = {
  name: string
  status: string
  email?: string | null
  company?: string | null
  country?: string | null
  product?: string | null
  mobile?: string | null
  attested: boolean
}

export function demoQueue(lookup: (id: number) => Sample | undefined) {
  let next = 1
  type DemoDelivery = Pick<Entry, 'id' | 'version' | 'stepIndex' | 'dueAt' | 'leadId'> & {
    lead: { name: string }
    status: 'scheduled' | 'stopped'
    reason: string | null
  }
  const deliveries = new Map<number, DemoDelivery[]>()
  const queues = new Map<number, Entry[]>()
  const error = (message: string) => Response.json({ error: message }, { status: 409 })
  const stale = () => error('The selection changed. Refresh and preview again.')
  function sample(draft: SequenceDraft, leadId: number, start: number): Recipient {
    const lead = lookup(leadId)
    const name = lead?.name ?? 'Unknown'
    const exclude = (reason: string) => ({ leadId, name, reasons: [reason], steps: [] })
    if (!lead || !['new', 'contacted'].includes(lead.status))
      return exclude('Lead is unavailable for outreach.')
    if (!lead.email && draft.steps.some((s) => s.channel === 'email'))
      return exclude('Email address is missing.')
    if (!lead.attested && draft.steps.some((s) => s.channel === 'whatsapp'))
      return exclude('WhatsApp consent has not been attested.')
    const preview = previewSequence(draft.steps, {
      firstName: name.split(' ')[0],
      name,
      company: lead.company ?? '',
      country: lead.country ?? '',
      product: lead.product ?? '',
    })
    if (preview.some((step) => step.missing.length))
      return exclude('A personalization field is missing.')
    const steps = preview.map(({ subject, subjectB, body, offsetHours }, index) => ({
      ...draft.steps[index],
      subject,
      subjectB,
      body,
      dueAt: new Date(start + offsetHours * 3600000).toISOString(),
    }))
    return { leadId, name, reasons: [], steps }
  }

  function request(
    draft: SequenceDraft,
    action: string,
    body: RequestInit['body'],
    paused: boolean,
  ) {
    const entries = queues.get(draft.id) ?? []
    const data = JSON.parse(String(body ?? '{}'))
    const scheduled = deliveries.get(draft.id) ?? []
    const enrolled = (id: number) =>
      entries.some((item) => item.leadId === id) || scheduled.some((item) => item.leadId === id)
    if (action === 'delivery')
      return Response.json({
        enabled: true,
        email: [{ id: 1, email: 'maya@harbor.example' }],
        whatsapp: [{ id: 1, name: 'Harbor Sales' }],
        entries: scheduled,
        stats: draft.steps.map(({ channel }, stepIndex) => ({
          stepIndex,
          channel,
          accepted: 0,
          delivered: 0,
          replied: 0,
          optedOut: 0,
        })),
      })
    if (action.startsWith('delivery/') && action.endsWith('/stop')) {
      const row = scheduled.find((item) => item.id === Number(action.split('/')[1]))
      if (!row || row.status !== 'scheduled' || row.version !== data.version) return stale()
      row.status = 'stopped'
      row.reason = 'Stopped by operator.'
      row.version++
      return Response.json({ ok: true })
    }
    if (action === 'delivery/preview' || action === 'delivery/approve') {
      if (paused) return error('Workspace outreach is paused.')
      if (data.version !== draft.version) return stale()
      const ids: number[] = data.leadIds
      if (!ids.length || ids.length > 25 || new Set(ids).size !== ids.length) return stale()
      const time =
        action === 'delivery/preview' ? Date.now() : Number(data.reviewToken?.split('.')[0])
      if (!Number.isFinite(time) || Date.now() - time > 900000) return stale()
      const recipients = []
      for (const leadId of ids) {
        if (enrolled(leadId)) return error('Remove leads already enrolled in this revision.')
        const result = sample(draft, leadId, time)
        if (result.reasons.length) return error(result.name + ' · ' + result.reasons[0])
        const lead = lookup(leadId)
        const steps = result.steps.map((step) =>
          step.channel === 'email'
            ? {
                ...step,
                destination: lead?.email,
                subject: data.variant === 'B' && step.subjectB ? step.subjectB : step.subject,
                body:
                  step.body +
                  '\n\n10 Sample Street, Mumbai\n\nUnsubscribe · https://harbor.example/unsubscribe',
              }
            : { ...step, destination: lead?.mobile },
        )
        recipients.push({ leadId, name: result.name, steps })
      }
      const reviewToken =
        time +
        '.' +
        JSON.stringify([
          draft.id,
          draft.version,
          data.emailId,
          data.whatsappId,
          data.variant,
          recipients,
        ])
      const sender = [data.emailId && 'maya@harbor.example', data.whatsappId && 'Harbor Sales']
        .filter(Boolean)
        .join(' · ')
      if (action === 'delivery/preview') return Response.json({ reviewToken, recipients, sender })
      if (data.reviewToken !== reviewToken) return stale()
      for (const item of recipients)
        scheduled.push({
          id: next++,
          leadId: item.leadId,
          lead: { name: item.name },
          stepIndex: 0,
          version: 1,
          status: 'scheduled',
          reason: null,
          dueAt: item.steps[0].dueAt,
        })
      deliveries.set(draft.id, scheduled)
      return Response.json({ count: recipients.length })
    }
    if (action === 'queue' || action === 'queue/sync') return Response.json({ entries })
    if (action === 'preview' || action === 'enroll') {
      if (data.version !== draft.version) return stale()
      const ids: number[] = data.leadIds
      const recipients = ids.map((id) => {
        const row = sample(draft, id, Date.now())
        if (enrolled(id)) row.reasons.push('Already enrolled in this revision.')
        if (paused) row.reasons.push('Workspace outreach is paused.')
        return row
      })
      const reviewToken = JSON.stringify([
        draft.id,
        draft.version,
        ids,
        recipients.map((r) => r.reasons),
      ])
      if (action === 'preview') return Response.json({ reviewToken, recipients })
      const eligible = recipients.filter((r) => !r.reasons.length)
      if (!eligible.length || data.reviewToken !== reviewToken) return stale()
      for (const item of eligible) {
        const step = item.steps[0]
        entries.push({
          id: next++,
          name: item.name,
          leadId: item.leadId,
          status: 'active',
          version: 1,
          stepIndex: 0,
          stepCount: item.steps.length,
          reason: null,
          step,
          dueAt: step.dueAt,
        })
      }
      queues.set(draft.id, entries)
      return Response.json({ count: eligible.length })
    }
    const item = entries.find((row) => row.id === Number(action.split('/')[1]))
    if (!item || item.version !== data.version || item.status !== 'active') return stale()
    if (data.action === 'stop') {
      item.status = 'stopped'
      item.reason = 'Stopped by a manager.'
      item.step = null
    } else {
      if (paused || Date.parse(item.dueAt) > Date.now()) return stale()
      if (item.stepIndex + 1 === item.stepCount) {
        item.status = 'completed'
        item.step = null
      } else {
        const nextIndex = item.stepIndex + 1
        const draftStep = draft.steps[nextIndex]
        const step = sample({ ...draft, steps: [draftStep] }, item.leadId, Date.now()).steps[0]
        if (!step) return stale()
        item.stepIndex = nextIndex
        item.step = step
        item.dueAt = step.dueAt
      }
    }
    item.version++
    return Response.json({ ok: true })
  }
  return {
    request,
    reset(id: number) {
      if (queues.get(id)?.some((item) => item.status === 'active')) return false
      if (deliveries.get(id)?.some((item) => item.status === 'scheduled')) return false
      deliveries.delete(id)
      queues.delete(id)
      return true
    },
  }
}
