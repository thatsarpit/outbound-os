import { hasConfirmedOutreach } from '../../../shared/inboxOutreach.js'
import type { DeliveryReviewFilter, DeliveryReviewItem, QueueWorkerStatus, ReceiptActivity } from '@/api/endpoints/inbox'
import { queryClient } from '@/lib/query-client'
import { notificationActions } from '@/stores/notification-store'
import type { InboxChannel, InboxMessage, InboxSenderAccount, Lead, ScheduledInboxEmail } from '@/api/types'

/**
 * A working inbox for the demo, held in memory.
 *
 * Each sample conversation has its own messages. A message sent from the
 * composer is added to its thread and then moves through sent, delivered and
 * read the way a real WhatsApp message does; the first message to each lead
 * also gets a reply, which lands in the thread and the notification bell.
 * Files attached in the composer stay in this tab as object URLs. Nothing
 * leaves the browser, and a reload starts over.
 */

function ago(minutes: number) {
  return new Date(Date.now() - minutes * 60_000).toISOString()
}

type Thread = {
  leadId: number
  leadName: string
  leadCompany: string
  leadEmail: string | null
  leadMobile: string | null
  channel: InboxChannel
  threadKey: string
  subject: string | null
  senderAccountId: number
  assignedToId: number | null
  assignedMemberKey?: string | null
  assignedMember?: { key: string; name: string } | null
  unread: boolean
  replyNeeded: boolean
  threadState: 'needs_reply' | 'assigned' | 'resolved'
  assignmentState: 'unassigned' | 'assigned' | 'assigned_to_me'
}

let liveOwnerKey: string | null = null

const SENDERS: Record<InboxChannel, InboxSenderAccount> = {
  whatsapp: {
    id: 1,
    channel: 'whatsapp',
    name: 'Acme Sales',
    email: null,
    senderName: 'Acme Sales',
    enabled: true,
    status: 'connected',
  },
  email: {
    id: 2,
    channel: 'email',
    name: 'Acme Sales',
    email: 'sales@acme.example',
    senderName: 'Maya from Acme',
    enabled: true,
    status: 'connected',
    isVerified: true,
  },
  imessage: {
    id: 3,
    channel: 'imessage',
    name: 'Sales Mac',
    email: null,
    senderName: 'Acme Sales',
    enabled: true,
    status: 'connected',
  },
  telegram: {
    id: 4,
    channel: 'telegram',
    name: '@acme_sales',
    email: null,
    senderName: 'Acme Sales',
    enabled: true,
    status: 'connected',
  },
}

const THREADS: Thread[] = [
  {
    leadId: 1,
    leadName: 'Rohan Mehta',
    leadCompany: 'Meridian Distributors',
    leadEmail: 'rohan@meridian.example',
    leadMobile: '+91 98765 00001',
    channel: 'whatsapp',
    threadKey: 'wa-1',
    subject: null,
    senderAccountId: 1,
    assignedToId: null,
    unread: true,
    replyNeeded: true,
    threadState: 'needs_reply',
    assignmentState: 'unassigned',
  },
  {
    leadId: 2,
    leadName: 'Sarah Whitfield',
    leadCompany: 'Northwind Retail',
    leadEmail: 's.whitfield@northwind.example',
    leadMobile: null,
    channel: 'email',
    threadKey: 'em-2',
    subject: 'Re: Quotation for Q3 supply agreement',
    senderAccountId: 2,
    assignedToId: 3,
    unread: true,
    replyNeeded: true,
    threadState: 'assigned',
    assignmentState: 'assigned',
  },
  {
    leadId: 3,
    leadName: 'Daniel Okafor',
    leadCompany: 'Lagos Medical Supply',
    leadEmail: null,
    leadMobile: '+234 800 000 0001',
    channel: 'imessage',
    threadKey: 'im-3',
    subject: null,
    senderAccountId: 3,
    assignedToId: 1,
    unread: false,
    replyNeeded: false,
    threadState: 'assigned',
    assignmentState: 'assigned_to_me',
  },
  {
    leadId: 4,
    leadName: 'Priya Nair',
    leadCompany: 'Kerala Hardware Traders',
    leadEmail: 'priya@kerala-traders.example',
    leadMobile: '+91 98765 00002',
    channel: 'telegram',
    threadKey: 'tg-4',
    subject: null,
    senderAccountId: 4,
    assignedToId: null,
    unread: false,
    replyNeeded: true,
    threadState: 'needs_reply',
    assignmentState: 'unassigned',
  },
  {
    leadId: 5,
    leadName: 'Tomas Berg',
    leadCompany: 'Nordic Build AB',
    leadEmail: 'tomas@nordic.example',
    leadMobile: '+46 70 000 0001',
    channel: 'whatsapp',
    threadKey: 'wa-5',
    subject: null,
    senderAccountId: 1,
    assignedToId: 3,
    unread: false,
    replyNeeded: true,
    threadState: 'needs_reply',
    assignmentState: 'assigned',
  },
  {
    leadId: 6,
    leadName: 'Kai Morgan',
    leadCompany: 'Harbour Supplies',
    leadEmail: 'kai@harbour.example',
    leadMobile: null,
    channel: 'email',
    threadKey: 'em-6',
    subject: 'Your product specification',
    senderAccountId: 2,
    assignedToId: 1,
    unread: false,
    replyNeeded: false,
    threadState: 'assigned',
    assignmentState: 'assigned_to_me',
  },
]

let nextId = 100

function message(
  leadId: number,
  direction: 'inbound' | 'outbound',
  minutesAgo: number,
  content: string,
  extra: Partial<InboxMessage> = {},
): InboxMessage {
  const thread = THREADS.find((t) => t.leadId === leadId)!
  const outbound = direction === 'outbound'
  return {
    id: (nextId += 1),
    leadId,
    channel: thread.channel,
    direction,
    content,
    subject: thread.channel === 'email' ? thread.subject : null,
    status: outbound ? 'read' : 'delivered',
    createdAt: ago(minutesAgo),
    sentAt: ago(minutesAgo),
    senderAccountId: outbound ? thread.senderAccountId : null,
    senderDisplay: outbound ? SENDERS[thread.channel].senderName : null,
    emailAccountId: thread.channel === 'email' && outbound ? 2 : null,
    emailMessageId: thread.channel === 'email' ? `<demo-${nextId}@acme.example>` : null,
    emailInReplyTo: null,
    waAccount: thread.channel === 'whatsapp' ? 1 : null,
    canReply: thread.channel !== 'imessage',
    canReact: ['whatsapp', 'telegram'].includes(thread.channel),
    reactions: [],
    replyToMessageId: null,
    mediaUrl: null,
    mediaType: null,
    mediaCaption: null,
    mediaFilename: null,
    ...extra,
  }
}

/* A drawing and a price list for the WhatsApp thread, so the demo shows files
   going both ways. */
const DRAWING_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
<rect width="480" height="300" fill="#f8fafc"/>
<g fill="none" stroke="#334155" stroke-width="2">
<rect x="60" y="120" width="260" height="60"/><polygon points="320,110 380,110 395,150 380,190 320,190"/>
<path d="M60 120 L60 180" stroke-dasharray="6 4"/>
<path d="M60 220 L320 220 M60 214 L60 226 M320 214 L320 226"/>
</g>
<text x="190" y="242" font-family="sans-serif" font-size="14" fill="#334155" text-anchor="middle">40 mm</text>
<text x="30" y="40" font-family="sans-serif" font-size="16" font-weight="600" fill="#0f172a">M8 hex bolt · A4 stainless</text>
<text x="30" y="62" font-family="sans-serif" font-size="12" fill="#64748b">Drawing HB-08-40 · rev C</text>
</svg>`

const files = new Map<number, Blob>()
const scheduledEmails = new Map<number, ScheduledInboxEmail[]>()
const scheduleRequests = new Map<string, ScheduledInboxEmail>()

for (const thread of THREADS.filter((row) => row.channel === 'email')) {
  scheduledEmails.set(thread.leadId, [
    {
      id: ++nextId,
      emailSubject: 'Re: Updated shipping estimate',
      status: 'queued',
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
      providerStatusReason: null,
    },
  ])
}

const MESSAGES: InboxMessage[] = [
  message(1, 'outbound', 110, 'I emailed the specification sheet for your enquiry.', {
    channel: 'email', subject: 'Specification sheet', senderAccountId: 2,
    senderDisplay: SENDERS.email.senderName, emailAccountId: 2, waAccount: null,
    status: 'sent',
  }),
  message(
    1,
    'outbound',
    95,
    'Hi Rohan, thanks for your enquiry on our website about M8 hex bolts. We stock them in A2 and A4 stainless. How many do you need each month?',
    {
      pricingCategory: 'marketing',
      pricingType: 'regular',
      billable: true,
    },
  ),
  message(1, 'inbound', 61, 'Hi, around 20,000 units a month. Can you share prices?'),
  message(1, 'outbound', 58, 'Here is our price list. M8 x 40 in A2 is on page 2.', {
    mediaType: 'pdf',
    mediaUrl: 'demo',
    mediaCaption: 'Here is our price list. M8 x 40 in A2 is on page 2.',
    mediaFilename: 'Acme-price-list-2026.pdf',
    pricingCategory: 'service',
    pricingType: 'free_customer_service',
    billable: false,
  }),
  message(
    1,
    'inbound',
    5,
    'This is the drawing we work to. Can you do A4 at the A2 price if we commit for a year?',
    {
      mediaType: 'image',
      mediaUrl: 'demo',
      mediaCaption:
        'This is the drawing we work to. Can you do A4 at the A2 price if we commit for a year?',
      mediaFilename: 'bolt-drawing.svg',
    },
  ),

  message(
    2,
    'outbound',
    300,
    'Hi Sarah,\n\nAs promised, here are the revised terms for the Q3 supply agreement: 5,000 boxes of 600x600 LED panels, delivered in three drops, net 45 payment.\n\nBest,\nMaya',
  ),
  message(
    2,
    'inbound',
    38,
    'Hi Maya,\n\nThanks for the revised terms. Our procurement lead has two questions on MOQ: can the first drop be 1,000 boxes instead of 1,700, and is the price held if we reorder in Q4?\n\nSarah',
  ),

  message(
    3,
    'outbound',
    140,
    'Shipping documents for order ACM-1038 are on their way by email: invoice, packing list and certificate of origin.',
  ),
  message(3, 'inbound', 122, 'Perfect, shipping docs received. We will confirm payment on Monday.'),

  message(4, 'outbound', 200, 'Thanks for your enquiry. Let me know when you are free to discuss delivery.', {
    channel: 'whatsapp', waAccount: 1, senderAccountId: 1, status: 'sent',
    senderDisplay: SENDERS.whatsapp.senderName,
  }),
  message(
    4,
    'inbound',
    190,
    'Enquiry: M10 hex bolts, 50,000 pieces, monthly. Galvanised is fine. Delivery to Kochi.',
  ),

  message(
    5,
    'outbound',
    1500,
    'Your order ACM-1042 is packed and ships tomorrow morning. Tracking follows once it is collected.',
  ),
  message(5, 'inbound', 1450, 'Order confirmed. Thanks for the quick turnaround.'),
  message(5, 'outbound', 10, 'Do you need anything else for this order?', {
    status: 'failed',
    providerStatusReason: 're_engagement_required',
  }),
  message(
    6,
    'outbound',
    20,
    'Hi Kai, here is the specification you requested. Let me know if you need any other details.',
    {
      status: 'sent',
      providerDeliveryStatus: 'soft_bounce',
      providerDeliveryAt: ago(18),
      providerStatusReason: 'brevo_webhook:soft_bounce',
    },
  ),
  message(
    6,
    'inbound',
    18,
    'This is a delivery status report. The destination mailbox is temporarily unavailable.',
    {
      emailInboundKind: 'delivery_report',
      subject: 'Delivery status notification',
    },
  ),
]

files.set(
  MESSAGES.find((message) => message.mediaType === 'pdf')!.id,
  new Blob(['%PDF-1.4\n% Acme Supplies price list (demo)\n'], { type: 'application/pdf' }),
)
files.set(MESSAGES.find((message) => message.mediaType === 'image')!.id, new Blob([DRAWING_SVG], { type: 'image/svg+xml' }))

/* One reply per lead, the first time you write to them. */
const REPLIES: Record<number, string> = {
  1: 'That works for us. Please send a proforma invoice for the first 20,000 in A4.',
  2: 'Thanks Maya, that answers both questions. I will take it to our procurement lead today.',
  3: 'Thank you. Payment is scheduled for Monday morning.',
  4: 'Yes please, send a quote with delivery to Kochi included.',
  5: 'Received, thanks. We will reorder next month.',
}
const replied = new Set<number>()

export const APPROVED_TEMPLATES = [
  {
    name: 'sales_reconnect',
    language: 'en_GB',
    category: 'MARKETING',
    body: 'Hi {{1}}, would you like us to follow up on your enquiry?',
    bodyVariables: ['1'],
    manualSupported: true,
  },
  {
    name: 'customer_check_in',
    language: 'en',
    category: 'MARKETING',
    body: 'Hi {{1}}, it’s Maya from Acme Supplies. How did your last order go? If you need anything else, reply here.\n\nReply STOP to opt out.',
    bodyVariables: ['1'],
    manualSupported: true,
  },
  {
    name: 'quote_follow_up',
    language: 'en',
    category: 'MARKETING',
    body: 'Hi {{1}}, thanks for your enquiry about {{2}}. Would you like an updated quote?',
    footer: 'Reply STOP to opt out.',
    bodyVariables: ['1', '2'],
    manualSupported: true,
  },
]
function demoSession(leadId: number) {
  const last = MESSAGES.filter(
    (row) => row.leadId === leadId && row.channel === 'whatsapp' && row.direction === 'inbound',
  ).slice(-1)[0]
  const expiresAt = last
    ? new Date(Date.parse(last.sentAt || last.createdAt) + 24 * 60 * 60_000).toISOString()
    : null
  const isOpen = Boolean(expiresAt && Date.parse(expiresAt) > Date.now())
  return {
    accountId: 1,
    lastInboundAt: last?.sentAt || null,
    expiresAt,
    isOpen,
    reason: isOpen ? 'open' : last ? 'expired' : 'no_customer_message',
    recipientAvailable: Boolean(THREADS.find(thread => thread.leadId === leadId)?.leadMobile),
    senderName: 'Acme Sales',
    senderPhone: '+1 555 010 0000',
  }
}

function summary(thread: Thread) {
  const own = MESSAGES.filter((m) => m.leadId === thread.leadId)
  const last = own[own.length - 1]
  const lastIn = [...own].reverse().find((m) => m.direction === 'inbound')
  const lastOut = [...own].reverse().find((m) => m.direction === 'outbound')
  const preview =
    last?.mediaType && !last.mediaCaption ? `[${last.mediaFilename}]` : (last?.content ?? '')
  return {
    ...thread,
    outreachChannels: [...new Set(own.filter(hasConfirmedOutreach).map(message => message.channel))],
    name: thread.leadName,
    senderDisplay:
      thread.channel === 'email'
        ? SENDERS.email.email
        : thread.channel === 'telegram'
          ? 'Telegram · @acme_sales'
          : null,
    assignedEmailAccountId: thread.channel === 'email' ? 2 : null,
    lastMessage: preview,
    lastMessagePreview: preview,
    lastMessageAt: last?.createdAt ?? null,
    lastInboundAt: lastIn?.createdAt ?? null,
    lastOutboundAt: lastOut?.createdAt ?? null,
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function refresh(leadId: number) {
  void queryClient.invalidateQueries({ queryKey: ['inbox-thread', leadId] })
  void queryClient.invalidateQueries({ queryKey: ['inbox-threads'] })
}

/** Move a sent message along the way WhatsApp reports it, then reply once. */
function playDelivery(sent: InboxMessage[], thread: Thread) {
  const step = (status: InboxMessage['status'], delay: number) =>
    window.setTimeout(() => {
      for (const m of sent) m.status = status
      refresh(thread.leadId)
    }, delay)
  step('delivered', 1200)
  if (thread.channel !== 'email') step('read', 2600)

  if (replied.has(thread.leadId)) return
  replied.add(thread.leadId)
  window.setTimeout(() => {
    const reply = message(
      thread.leadId,
      'inbound',
      0,
      REPLIES[thread.leadId] ?? 'Thanks, received.',
    )
    MESSAGES.push(reply)
    thread.unread = true
    thread.replyNeeded = true
    thread.threadState = thread.assignmentState === 'unassigned' ? 'needs_reply' : 'assigned'
    refresh(thread.leadId)
    notificationActions.addNotification({
      id: `demo-reply-${reply.id}`,
      title: `${thread.leadName} replied`,
      message: `${thread.leadName} replied: "${reply.content}"`,
      timestamp: reply.createdAt,
      severity: 'success',
      kind: 'reply_received',
      leadId: thread.leadId,
      channel: thread.channel === 'telegram' ? null : thread.channel,
      threadKey: thread.threadKey,
      read: false,
    })
  }, 5200)
}

async function readBody(init?: RequestInit): Promise<Record<string, unknown>> {
  if (!init?.body || typeof init.body !== 'string') return {}
  try {
    return JSON.parse(init.body) as Record<string, unknown>
  } catch {
    return {}
  }
}

/**
 * Answers the inbox's requests from memory. Returns null for anything that is
 * not the inbox, so the caller can fall through to the static fixtures.
 */
export async function handleInboxRequest(
  url: string,
  init?: RequestInit,
  leads: Array<
    Pick<Lead, 'id' | 'name'> & Partial<Pick<Lead, 'assignedToId' | 'assignedMemberKey' | 'dealValue' | 'convertedAt'>> & { status?: string }
  > = [],
): Promise<Response | null> {
  const method = (init?.method || 'GET').toUpperCase()
  const path = new URL(url, window.location.origin)
  const emailAction = path.pathname.match(/^\/api\/inbox\/threads\/(\d+)\/scheduled-emails\/(\d+)$/)
  if (emailAction && (method === 'PATCH' || method === 'DELETE')) {
    const email = scheduledEmails.get(Number(emailAction[1]))?.find(row => row.id === Number(emailAction[2]))
    if (!email || email.status !== 'queued') return Response.json({ error: 'This sample email is no longer queued.' }, { status: 409 })
    if (method === 'DELETE') {
      email.status = 'cancelled'
      email.providerStatusReason = 'scheduled_email_cancelled_by_operator'
    } else {
      const { scheduledAt } = JSON.parse(String(init?.body ?? '{}'))
      if (!(Date.parse(scheduledAt) > Date.now())) return Response.json({ error: 'Choose a future time.' }, { status: 400 })
      email.scheduledAt = scheduledAt
    }
    return Response.json({ success: true })
  }

  const members = [
    {
      key: 'local:local:1',
      name: 'Maya Collins',
      provider: 'local',
      externalId: '1',
      orgId: 'local',
      role: 'admin',
      email: 'maya@acme.example',
    },
    {
      key: 'local:local:3',
      name: 'Sample teammate',
      provider: 'local',
      externalId: '3',
      orgId: 'local',
      role: 'agent',
      email: 'teammate@acme.example',
    },
  ]
  const assign = (leadId: number, key: string | null) => {
    const member = members.find((item) => item.key === key) || null
    const ownership = {
      assignedMemberKey: member?.key || null,
      assignedMember: member,
      assignedToId: member ? Number(member.externalId) : null,
    }
    const lead = leads.find((item) => item.id === leadId)
    const thread = THREADS.find((item) => item.leadId === leadId)
    if (lead) Object.assign(lead, ownership)
    if (thread) {
      Object.assign(thread, ownership)
      thread.assignmentState = !member
        ? 'unassigned'
        : member.externalId === '1'
          ? 'assigned_to_me'
          : 'assigned'
      if (!thread.replyNeeded && thread.threadState !== 'resolved') thread.threadState = 'assigned'
      refresh(leadId)
    }
    return ownership
  }
  if (path.pathname === '/api/workspace/members') return json({ members })
  if (path.pathname === '/api/workspace/live-owner') {
    if (method === 'PUT') liveOwnerKey = members[0].key
    return json({ memberKey: liveOwnerKey })
  }
  const deal = path.pathname.match(/^\/api\/leads\/(\d+)\/deal$/)
  if (deal && method === 'PATCH') {
    const body = await readBody(init)
    const lead = leads.find(item => item.id === Number(deal[1]))
    if (!lead) return json({ error: 'Lead not found.' }, 404)
    lead.dealValue = Number(body.dealValue)
    lead.convertedAt = new Date().toISOString()
    lead.status = 'closed'
    return json({ ok: true, lead })
  }
  const assignment = path.pathname.match(/^\/api\/leads\/(\d+)\/assign$/)
  if (assignment && method === 'POST') {
    const body = await readBody(init)
    if (body.memberKey !== null && !members.some((item) => item.key === body.memberKey))
      return json({ error: 'Choose a sample teammate' }, 400)
    const id = Number(assignment[1])
    return json({ id, ...assign(id, body.memberKey as string | null) })
  }

  const emailFiles = path.pathname.match(/^\/api\/messages\/(\d+)\/email-attachments(?:\/(\d+))?$/)
  if (emailFiles && method === 'GET') {
    const message = MESSAGES.find(
      (row) =>
        row.id === Number(emailFiles[1]) && row.channel === 'email' && row.direction === 'inbound',
    )
    if (!message) return json({ error: 'Inbound email message not found.' }, 404)
    const hasFile =
      message.id === MESSAGES.find((row) => row.leadId === 2 && row.direction === 'inbound')?.id
    const content = 'Sample customer specification. This file contains demonstration data only.\n'
    if (emailFiles[2] !== undefined)
      return hasFile && emailFiles[2] === '0'
        ? new Response(content, {
            headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
          })
        : json({ error: 'Email attachment not found.' }, 404)
    return json({
      retained: true,
      items: hasFile
        ? [
            {
              index: 0,
              filename: 'sample-specification.txt',
              contentType: 'text/plain',
              size: new TextEncoder().encode(content).length,
            },
          ]
        : [],
    })
  }

  const media = path.pathname.match(/\/api\/messages\/(\d+)\/media$/)
  if (media) {
    const blob = files.get(Number(media[1]))
    return blob
      ? new Response(blob, { status: 200, headers: { 'Content-Type': blob.type } })
      : json({ error: 'Not found' }, 404)
  }

  if (path.pathname.endsWith('/api/media/upload') && method === 'POST') {
    const file = init?.body instanceof FormData ? init.body.get('file') : null
    if (!(file instanceof File)) return json({ error: 'No file' }, 400)
    const id = (nextId += 1)
    files.set(id, file)
    return json({
      id,
      filename: file.name,
      originalName: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      path: `demo/${file.name}`,
      createdAt: new Date().toISOString(),
    })
  }
  if (/\/api\/media\/\d+$/.test(path.pathname) && method === 'DELETE') {
    return new Response(null, { status: 204 })
  }

  if (/\/api\/whatsapp\/accounts\/\d+\/templates$/.test(path.pathname))
    return json({ ok: true, templates: APPROVED_TEMPLATES })

  if (path.pathname === '/api/messages/review' && method === 'GET') {
    const status = path.searchParams.get('status') ?? 'attention'
    const channel = path.searchParams.get('channel')
    const review: DeliveryReviewItem[] = [
      {
        id: 90601,
        leadId: 1,
        leadName: THREADS[0].leadName,
        campaignId: null,
        channel: 'whatsapp',
        status: 'unconfirmed',
        detail: 'Check the sending provider’s history before sending again.',
        providerCode: null,
        updatedAt: ago(12),
        scheduledAt: null,
      },
      {
        id: 90602,
        leadId: 2,
        leadName: THREADS[1].leadName,
        campaignId: null,
        channel: 'email',
        status: 'bounced',
        detail: 'The email provider reported a hard bounce. Check the address and its suppression status.',
        providerCode: null,
        updatedAt: ago(27),
        scheduledAt: null,
      },
    ]
    for (const [leadId, emails] of scheduledEmails.entries()) {
      const thread = THREADS.find((row) => row.leadId === leadId)
      if (!thread) continue
      for (const row of emails) {
        review.push({
          id: row.id, leadId, leadName: thread.leadName, campaignId: null, channel: 'email',
          status: 'queued', detail: 'Waiting for the queue worker.', providerCode: null,
          updatedAt: ago(0), scheduledAt: row.scheduledAt,
        })
      }
    }
    review.push({
      id: 90603,
      leadId: 2,
      leadName: THREADS[1].leadName,
      campaignId: null,
      channel: 'email',
      status: 'queued',
      detail: 'Waiting for the queue worker.',
      providerCode: null,
      updatedAt: ago(18),
      scheduledAt: ago(12),
      overdue: true,
    })
    const matchesChannel = review.filter(row => !channel || row.channel === channel)
    const groups: Record<DeliveryReviewFilter, DeliveryReviewItem[]> = {
      failed: matchesChannel.filter(row => row.status === 'bounced'),
      unconfirmed: matchesChannel.filter(row => row.status === 'unconfirmed'),
      attention: matchesChannel.filter(row => row.status === 'unconfirmed' || row.status === 'bounced'),
      queued: matchesChannel.filter(row => row.status === 'queued'),
      overdue: matchesChannel.filter(row => row.overdue),
      sending: [],
    }
    const items = groups[status as DeliveryReviewFilter] || []
    const counts = Object.fromEntries(Object.entries(groups).map(([filter, rows]) => [filter, rows.length]))
    const workers: QueueWorkerStatus[] = [
      { worker: 'whatsapp', intervalMinutes: 2, lastScanAt: ago(1), state: 'recent' },
      { worker: 'email', intervalMinutes: 2, lastScanAt: ago(12), state: 'stale' },
      { worker: 'imessage', intervalMinutes: 1, lastScanAt: null, state: 'not_recorded' },
      { worker: 'campaigns', intervalMinutes: 1, lastScanAt: ago(1), state: 'recent' },
    ]
    const receiptActivity: ReceiptActivity[] = [
      { source: 'whatsapp', lastReceivedAt: ago(4), unmatched: 2 },
      { source: 'brevo', lastReceivedAt: null, unmatched: 0 },
    ]
    return json({ items: items.slice(0, 25), counts, total: items.length, page: 1, pages: 1, workers, receiptActivity, overdueGraceMinutes: 5 })
  }

  if (path.pathname.endsWith('/api/inbox/senders')) {
    return json(Object.values(SENDERS))
  }

  const reaction = path.pathname.match(/\/api\/inbox\/threads\/(\d+)\/messages\/(\d+)\/reaction$/)
  if (reaction && method === 'POST') {
    const body = await readBody(init)
    const target = MESSAGES.find(
      (m) => m.id === Number(reaction[2]) && m.leadId === Number(reaction[1]),
    )
    if (!target) return json({ error: 'Message unavailable' }, 404)
    target.reactions = [
      ...(target.reactions || []).filter((r) => !r.own),
      ...(body.emoji ? [{ emoji: String(body.emoji), own: true }] : []),
    ]
    return json({ success: true })
  }
  const detail = path.pathname.match(
    /\/api\/inbox\/threads\/(\d+)(\/(resolve|reopen|assign-self|read))?$/,
  )
  if (detail) {
    const thread = THREADS.find((t) => t.leadId === Number(detail[1]))
    if (!thread) return json({ error: 'Conversation not found' }, 404)
    const action = detail[3]
    if (action === 'resolve') {
      thread.threadState = 'resolved'
      thread.replyNeeded = false
    } else if (action === 'reopen') {
      thread.threadState = thread.assignmentState === 'unassigned' ? 'needs_reply' : 'assigned'
    } else if (action === 'assign-self') {
      assign(thread.leadId, 'local:local:1')
    } else if (action === 'read') {
      thread.unread = false
    }
    if (action) refresh(thread.leadId)
    return json({
      ...summary(thread),
      id: thread.leadId,
      whatsappSession: demoSession(thread.leadId),
      status: thread.threadState,
      messages: MESSAGES.filter((m) => m.leadId === thread.leadId),
      scheduledEmails: scheduledEmails.get(thread.leadId) || [],
      senderAccount: SENDERS[thread.channel],
      availableSenderAccounts: [SENDERS[thread.channel]],
    })
  }

  if (path.pathname.endsWith('/api/inbox/threads')) {
    const channel = path.searchParams.get('channel')
    const state = path.searchParams.get('state')
    const search = (path.searchParams.get('search') || '').toLowerCase()
    const threads = THREADS.map(summary)
      .filter(t => !channel || MESSAGES.some(m => m.leadId === t.leadId && m.channel === channel))
      .filter(
        (t) => path.searchParams.get('assigned') !== 'false' || t.assignmentState === 'unassigned',
      )
      .filter((t) => path.searchParams.get('assignedToMe') !== 'true' || t.assignedToId === 1)
      .filter((t) => {
        if (!state || state === 'all') return true
        if (state === 'needs_reply') return t.replyNeeded
        if (state === 'waiting') return !t.replyNeeded && t.threadState !== 'resolved'
        if (state === 'assigned') return t.assignmentState !== 'unassigned'
        if (state === 'unassigned') return t.assignmentState === 'unassigned'
        return t.threadState === state
      })
      .filter(
        (t) =>
          !search ||
          `${t.leadName} ${t.leadCompany} ${t.lastMessage}`.toLowerCase().includes(search),
      )
      .sort((a, b) => String(b.lastMessageAt).localeCompare(String(a.lastMessageAt)))
    const page = Math.max(1, Number(path.searchParams.get('page')) || 1)
    const limit = Math.max(1, Number(path.searchParams.get('limit')) || 50)
    return json({
      threads: threads.slice((page - 1) * limit, page * limit),
      total: threads.length,
      page,
      pages: Math.ceil(threads.length / limit),
      unread: THREADS.filter((t) => t.unread).length,
      needsReply: THREADS.filter((t) => t.replyNeeded && t.threadState !== 'resolved').length,
    })
  }

  if (path.pathname.endsWith('/api/inbox/send') && method === 'POST') {
    const body = await readBody(init)
    const thread = THREADS.find((t) => t.leadId === Number(body.leadId))
    if (!thread) return json({ error: 'Conversation not found' }, 404)
    const chosen = body.whatsappTemplate as { name: string; parameters: string[] } | undefined
    const approved = chosen && APPROVED_TEMPLATES.find((row) => row.name === chosen.name)
    const quotedMessageId = body.replyToMessageId ? Number(body.replyToMessageId) : null
    const text = approved
      ? approved.body.replace(
          /\{\{\s*(\d+)\s*\}\}/g,
          (_match, index) => chosen?.parameters[Number(index) - 1] || '',
        )
      : String(body.text ?? body.body ?? '').trim()
    if (body.channel === 'whatsapp' && !approved && !demoSession(thread.leadId).isOpen)
      return json(
        { error: 'WhatsApp requires an approved template for this message.' },
        409,
      )
    if (text.includes('[demo-fail]'))
      return json({
        success: false,
        error: 'Sample provider rejected this send. Your draft is still here.',
      })
    if (body.scheduledAt != null) {
      const scheduledAt = String(body.scheduledAt)
      if (body.channel !== 'email' || !(Date.parse(scheduledAt) > Date.now()) || !text) {
        return json({ error: 'Enter an email and choose a future date and time.' }, 400)
      }
      const key = body.clientMessageId ? `${thread.leadId}:${body.clientMessageId}` : null
      const previous = key && scheduleRequests.get(key)
      if (previous) return json({ success: true, scheduled: true, message: previous })
      const email: ScheduledInboxEmail = {
        id: ++nextId,
        emailSubject: String(body.subject || 'No subject'),
        status: 'queued',
        scheduledAt,
        providerStatusReason: null,
      }
      scheduledEmails.set(thread.leadId, [email, ...(scheduledEmails.get(thread.leadId) || [])])
      if (key) scheduleRequests.set(key, email)
      return json({ success: true, scheduled: true, scheduledAt, message: email })
    }
    const attachmentIds = Array.isArray(body.attachmentIds) ? (body.attachmentIds as number[]) : []
    const sent: InboxMessage[] = []

    attachmentIds.forEach((fileId, index) => {
      const file = files.get(fileId)
      if (!file) return
      const kind = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : file.type === 'application/pdf'
              ? 'pdf'
              : 'document'
      const caption = index === 0 ? text : ''
      const m = message(
        thread.leadId,
        'outbound',
        0,
        caption || `[${file instanceof File ? file.name : 'file'}]`,
        {
          status: 'sent',
          mediaType: kind,
          mediaUrl: 'demo',
          mediaCaption: caption || null,
          mediaFilename: file instanceof File ? file.name : 'file',
        },
      )
      files.set(m.id, file)
      sent.push(m)
    })
    if (sent.length === 0) {
      if (!text) return json({ error: 'Reply cannot be empty' }, 400)
      sent.push(
        message(thread.leadId, 'outbound', 0, text, {
          status: 'sent',
          replyToMessageId: quotedMessageId,
        }),
      )
    }

    MESSAGES.push(...sent)
    thread.unread = false
    thread.replyNeeded = false
    if (thread.threadState === 'needs_reply') thread.threadState = 'assigned'
    playDelivery(sent, thread)
    return json({ success: true, message: sent[sent.length - 1] })
  }

  return null
}
