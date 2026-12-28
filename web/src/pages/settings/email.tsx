import { EmailFooterPreview } from '@/components/outreach/email-footer-preview'
import { AlertTriangle, Loader2, Mail, Shield, CheckCircle2, Clock, Power } from 'lucide-react'
import { SettingsPanel } from '@/components/settings/settings-panel'
import { ActionButton } from '@/components/settings/settings-action-button'
import { MiniStat, StatCard } from '@/components/settings/settings-stats'
import { SettingsField, SelectField, TextareaField } from '@/components/settings/settings-fields'
import { cn } from '@/lib/utils'
import { useEmailAccounts } from '@/hooks/use-email-accounts'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '@/api/client'
import type { EmailAccount, WhatsAppAccount } from '@/api/types'
import { systemApi } from '@/api/endpoints/system'
import { onboardingApi } from '@/api/endpoints/onboarding'
import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { useAuthStore } from '@/stores/auth-store'
import { workspaceId } from '@/lib/workspace-path'

export default function EmailSettingsPage() {
  const { isEnabled, loading, isError } = useWorkspaceChannels()
  const scope = useAuthStore((state) => state.dashboardScope)
  const showLegacy = isEnabled('whatsapp')
  const { data: identities } = useQuery({
    queryKey: ['legacy-sender-identities', workspaceId, scope],
    queryFn: () => api.get<WhatsAppAccount[]>('/whatsapp/accounts'),
    enabled: showLegacy,
  })
  const accounts = showLegacy && Array.isArray(identities) ? identities : []
  const { data: profile } = useQuery({
    queryKey: ['workspace-profile', workspaceId, scope],
    queryFn: onboardingApi.getProfile,
  })
  const { data: health } = useQuery({
    queryKey: ['system-health', workspaceId, scope],
    queryFn: systemApi.getHealth,
    refetchInterval: 30_000,
  })
  const {
    emailAccounts,
    emailAccountsLoading,
    selectedEmailAccountId,
    setSelectedEmailAccountId,
    selectedEmailAccount,
    emailAccountForm,
    setEmailAccountForm,
    emailAccountMutation,
  } = useEmailAccounts()
  if (emailAccountsLoading) {
    return (
      <div className="flex items-center justify-center h-[40vh]">
        <Loader2 className="w-8 h-8 text-accent animate-spin" />
      </div>
    )
  }

  const totalEmailAccounts = emailAccounts.length
  const emailDisabled = !loading && !isError && !isEnabled('email')
  const activationReported = health?.health?.issues?.some(
    (issue) => issue.code === 'smtp_activation_required',
  )
  const activationRequired = (account: EmailAccount) =>
    health?.health?.issues?.some(
      (issue) => issue.code === 'smtp_activation_required' && issue.senderIds?.includes(account.id),
    ) || /\bsmtp\s+account\s+(?:is\s+)?not\s+(?:yet\s+)?activated\b/i.test(account.lastError ?? '')
  const connection = (account: EmailAccount) => {
    if (emailDisabled) return 'Email disabled'
    if (!account.enabled) return 'Disabled'
    if (activationRequired(account)) return 'Sending blocked'
    if (account.lastError) return 'Check connection'
    return account.status === 'verified' ? 'Connection verified' : 'Verification required'
  }
  const blocked = emailAccounts.filter(activationRequired)
  const legacy = accounts.find((a) => String(a.id) === emailAccountForm?.whatsappAccountId)
  const draftName =
    legacy?.personaName || emailAccountForm?.senderName.trim() || profile?.EMAIL_SIGNATURE_NAME
  const company = legacy?.companyName || profile?.BUSINESS_NAME
  return (
    <div className="space-y-6">
      {emailDisabled && (
        <p className="rounded-md border border-border bg-surface-raised p-4 text-sm">
          Email outreach is disabled. Manage channels in{' '}
          <Link className="underline" to="/settings/channels">
            Channel settings
          </Link>
          .
        </p>
      )}
      {!emailDisabled && (blocked.length > 0 || activationReported) && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-danger/40 bg-danger-muted/40 px-5 py-4 text-sm text-danger"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-2">
            <p className="font-semibold">SMTP activation required for email delivery</p>
            <p className="break-words">
              {blocked.length > 0
                ? `Affected senders include ${blocked.map((account) => account.email).join(', ')}.`
                : 'A recent delivery failed before the provider activated sending. The affected mailbox was not recorded.'}
            </p>
            <p>
              Ask your email provider to activate sending.{' '}
              {blocked.some(account=>account.provider==='brevo') && (
              <a
                className="underline"
                href="https://help.brevo.com/hc/en-us/requests/new"
                target="_blank"
                rel="noreferrer"
              >
                Contact provider support
              </a>)}{' '}
              Once activated,{' '}
              <Link className="underline" to="/integrations/email">
                send a test to yourself
              </Link>{' '}
              before resuming outreach.
            </p>
          </div>
        </div>
      )}

      <SettingsPanel
        icon={Mail}
        title="Email senders"
        description="Choose a mailbox to edit its sender identity, signature and sending limits."
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <MiniStat label="Total senders" value={String(totalEmailAccounts)} />
          <MiniStat
            label="Enabled"
            value={String(emailAccounts.filter((account) => account.enabled).length)}
          />
          <MiniStat
            label="Sent today"
            value={String(
              emailAccounts.reduce((sum, account) => sum + (account.sentToday || 0), 0),
            )}
          />
        </div>
        {emailAccounts.length === 0 ? (
          <div className="rounded-md border border-dashed border-border bg-surface-raised/50 p-6 text-sm text-text-secondary">
            <Link className="underline" to="/integrations/email">
              Connect your first email sender
            </Link>{' '}
            to set its defaults.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {emailAccounts.map((acc) => {
              const active = acc.id === selectedEmailAccountId
              return (
                <button
                  key={acc.id}
                  aria-pressed={active}
                  onClick={() => setSelectedEmailAccountId(acc.id)}
                  className={cn(
                    'rounded-md border p-4 text-left transition-all',
                    active
                      ? 'border-accent bg-accent-muted/30'
                      : 'border-border bg-surface hover:border-accent/30 hover:bg-surface-raised',
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{acc.email}</p>
                      <p className="mt-1 truncate text-xs text-text-muted">
                        {acc.senderName || acc.name || 'Unnamed sender'}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase',
                        acc.enabled
                          ? 'bg-success-muted text-success'
                          : 'bg-surface-raised text-text-muted',
                      )}
                    >
                      {acc.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                    <span
                      className={cn(
                        'rounded-full px-2 py-1',
                        activationRequired(acc)
                          ? 'bg-danger-muted text-danger'
                          : 'bg-surface-raised text-text-secondary',
                      )}
                    >
                      {connection(acc)}
                    </span>
                    <span className="rounded-full bg-surface-raised px-2 py-1 text-text-muted">
                      {acc.sentToday ?? 0} sent today
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </SettingsPanel>

      {selectedEmailAccount && emailAccountForm && (
        <SettingsPanel
          icon={Shield}
          title="Sender identity"
          description={`Replies go to ${selectedEmailAccount.email}. Your signature is appended to outgoing HTML emails.`}
          footer={
            <ActionButton
              onClick={() => emailAccountMutation.mutate()}
              pending={emailAccountMutation.isPending}
              label="Save email account"
            />
          }
        >
          <div className="grid gap-4 lg:grid-cols-4">
            <StatCard icon={Mail} label="Address" value={selectedEmailAccount.email} />
            <StatCard icon={CheckCircle2} label="Status" value={connection(selectedEmailAccount)} />
            <StatCard
              icon={Clock}
              label="Daily Limit"
              value={String(selectedEmailAccount.dailyLimit ?? 0)}
            />
            <StatCard
              icon={Power}
              label="Sent Today"
              value={String(selectedEmailAccount.sentToday ?? 0)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SettingsField
              label="Internal label"
              value={emailAccountForm.name}
              onChange={(v) => setEmailAccountForm({ ...emailAccountForm, name: v })}
            />
            <SettingsField
              label="Sender name (From)"
              value={emailAccountForm.senderName}
              onChange={(v) => setEmailAccountForm({ ...emailAccountForm, senderName: v })}
              placeholder={emailAccountForm.name || selectedEmailAccount.email}
            />
            <SettingsField
              label="Hourly Limit"
              value={emailAccountForm.hourlyLimit}
              onChange={(v) => setEmailAccountForm({ ...emailAccountForm, hourlyLimit: v })}
              type="number"
            />
            <SettingsField
              label="Daily Limit"
              value={emailAccountForm.dailyLimit}
              onChange={(v) => setEmailAccountForm({ ...emailAccountForm, dailyLimit: v })}
              type="number"
            />
          </div>

          <div className="space-y-2 rounded-md border border-border bg-surface-raised p-4 text-sm">
            <p className="break-words">
              From{' '}
              {emailAccountForm.senderName || emailAccountForm.name || selectedEmailAccount.email}{' '}
              &lt;{selectedEmailAccount.email}&gt;
            </p>
            {showLegacy &&
            emailAccountForm.whatsappAccountId &&
            (!legacy?.personaName || !legacy.companyName) ? (
              <p>Check the linked sender identity before generating drafts.</p>
            ) : draftName && company ? (
              <p>
                Drafts use {draftName} at {company} unless the lead has its own assigned identity.
              </p>
            ) : (
              Boolean(profile) && (
                <p>
                  To generate drafts, add a sender name above and a business name in{' '}
                  <Link className="underline" to="/settings/workspace">
                    Workspace settings
                  </Link>
                  .
                </p>
              )
            )}
          </div>
          {accounts.length > 0 && (
            <SelectField
              label="Existing draft identity (optional)"
              value={emailAccountForm.whatsappAccountId}
              onChange={(value) =>
                setEmailAccountForm({ ...emailAccountForm, whatsappAccountId: value })
              }
              options={[
                { value: '', label: 'Use email sender identity' },
                ...accounts
                  .filter(
                    (wa) =>
                      (wa.personaName && wa.companyName) ||
                      String(wa.id) === emailAccountForm.whatsappAccountId,
                  )
                  .map((wa) => ({
                    value: String(wa.id),
                    label: `${wa.personaName || wa.name} @ ${wa.companyName || 'unset'} (#${wa.id})`,
                  })),
              ]}
            />
          )}

          <TextareaField
            label="Signature (HTML or plain text)"
            value={emailAccountForm.signature}
            onChange={(v) => setEmailAccountForm({ ...emailAccountForm, signature: v })}
            rows={4}
          />
          {!loading && !isError && !emailDisabled && selectedEmailAccount.enabled && (
            <EmailFooterPreview />
          )}
        </SettingsPanel>
      )}
    </div>
  )
}
