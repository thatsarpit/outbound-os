import type { EmailAccount } from '../api/types'
import type { SystemHealthIssue } from '../api/endpoints/system'
import { emailAccountHealth } from './email-health.ts'

type RecordState = 'found' | 'missing' | 'unknown'
export type SenderDomainRecords = {
  domain: string
  checkedAt: string
  mx: RecordState
  spf: RecordState
  dkim: RecordState | 'partial'
  dmarc: RecordState
}

export function activationRequired(account: EmailAccount, issues: SystemHealthIssue[] = []) {
  return (
    issues.some(
      (issue) => issue.code === 'smtp_activation_required' && issue.senderIds?.includes(account.id),
    ) ||
    account.lastError === 'smtp_activation_required' ||
    /\bsmtp\s+account\s+(?:is\s+)?not\s+(?:yet\s+)?activated\b/i.test(account.lastError ?? '')
  )
}

export function senderReadiness(
  account: EmailAccount,
  issues: SystemHealthIssue[] = [],
  records?: SenderDomainRecords,
  now = Date.now(),
) {
  const health = emailAccountHealth(account, now)
  const blocked = activationRequired(account, issues)
  const connected = health.sending === 'verified' && !account.lastError
  const validTime = (time?: string | null) => !!time && Date.parse(time) <= now
  const delivery = validTime(account.lastConfirmedDeliveryAt)
    ? account.lastConfirmedDeliveryAt
    : null
  const reply = validTime(account.lastMatchedReplyAt) ? account.lastMatchedReplyAt : null
  const source =
    account.receivingProvider === 'cloudflare'
      ? account.lastCloudflareReceiptAt
      : account.lastImapReceiptAt
  const received = validTime(source) ? source : null
  const receiving = health.receiving === 'current' || (health.receiving === 'direct' && !!received)
  const inbox = {
    current: 'Sync current',
    stale: 'Sync overdue',
    direct: received ? 'Mail received' : 'Awaiting mail',
    paused: 'Paused',
    error: 'Check connection',
    not_configured: 'Not connected',
    invalid_timestamp: 'Sync time unavailable',
    never_synced: 'Awaiting first sync',
  }[health.receiving]
  const domain =
    records &&
    validTime(records.checkedAt) &&
    records.domain.toLowerCase() ===
      account.email.slice(account.email.lastIndexOf('@') + 1).toLowerCase()
      ? records
      : undefined
  const published = domain?.spf === 'found' && domain.dkim === 'found' && domain.dmarc === 'found'

  // Provider acceptance and ordinary outbound receipts cannot establish that
  // a specific sign-in test arrived. Keep that distinction visible to admins.
  function nextStep() {
    if (!account.enabled) return 'Enable this sender to test delivery.'
    if (blocked) return 'Ask your email provider to activate sending, then repeat the test.'
    if (!connected) return 'Check your sending credentials and choose Verify sending.'
    if (!domain) return 'Check domain records and confirm authentication with your email provider.'
    if (!published) return 'Compare the records below with the settings from your email provider.'
    if (health.receiving === 'not_configured') return 'Connect a reply inbox for this sender.'
    if (!receiving) return 'Check that incoming mail reaches this inbox.'
    if (!delivery) return 'Connect delivery events and check your test inbox.'
    if (!reply) return 'Reply to a test message and check that the reply appears in Inbox.'
    return 'Confirm that your latest test reached your inbox and passed authentication.'
  }
  return {
    blocked,
    connected,
    delivery,
    reply,
    receiving,
    received,
    inbox,
    domain,
    published,
    next: nextStep(),
  }
}
