import { CheckCircle, Loader2, Mail, Phone, RotateCcw, User, UserPlus, X } from 'lucide-react'
import { LeadCallLink } from '@/components/leads/lead-call-link'
import { leadPhoneHref } from '../../../../shared/leadPhone.js'
import type { ReactNode } from 'react'
import type { ConversationChannel, InboxThreadDetail } from '@/api/types'
import { ChannelBadge } from './channel-badge'
import { ThreadStatePill } from './thread-state-pill'

export function ThreadHeader({
  thread,
  activeChannel,
  actions,
  drawer = false,
  onClose,
  onResolve,
  onReopen,
  onAssignSelf,
  isMutating = false,
}: {
  thread?: InboxThreadDetail | null
  activeChannel: ConversationChannel | null
  actions?: ReactNode
  drawer?: boolean
  onClose?: () => void
  onResolve?: () => void
  onReopen?: () => void
  onAssignSelf?: () => void
  isMutating?: boolean
}) {
  const isResolved = thread?.threadState === 'resolved'
  const isUnassigned = thread?.assignmentState === 'unassigned'
  const assignee = thread?.assignedMember?.name
  const assignmentLabel = assignee
    ? `Assigned to ${assignee}`
    : thread?.assignedToId || thread?.assignedMemberKey
      ? 'Assigned to a teammate'
      : thread?.threadState === 'unassigned' ? null : 'Unassigned'

  return (
    <div className="shrink-0 border-b border-border px-4 py-3 sm:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-muted text-accent">
              <User className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-text-primary">
                  {thread?.leadName || thread?.name || 'Loading conversation'}
                </h2>
                {activeChannel && <span className="inline-flex items-center gap-1.5 text-[11px] text-text-muted">
                  Reply via <ChannelBadge channel={activeChannel} />
                </span>}
                {thread?.threadState && <ThreadStatePill state={thread.threadState} compact />}
              </div>
              <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-text-muted">
                {thread?.leadMobile && leadPhoneHref(thread.leadMobile) && !thread.leadEmail && (
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <Phone className="h-3.5 w-3.5" />
                    {thread.leadMobile}
                  </span>
                )}
                {thread?.leadEmail && (
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <Mail className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate" title={thread.leadEmail}>
                      {thread.leadEmail}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>
          {activeChannel === 'email' && thread?.subject && (
            <p title={thread.subject} className="mt-2 truncate text-xs text-text-secondary">
              Subject:{' '}
              <span className="text-text-primary">
                {/\{\{\s*contact\./i.test(thread.subject) ? 'Campaign email' : thread.subject}
              </span>
            </p>
          )}
          {thread && assignmentLabel && (
            <p className="mt-2 truncate text-xs text-text-muted">{assignmentLabel}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 lg:justify-end">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <LeadCallLink phone={thread?.leadMobile} />
            {thread && (
              <>
                {!isResolved && onResolve && (
                  <button
                    type="button"
                    onClick={onResolve}
                    disabled={isMutating}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-success-muted hover:text-success disabled:opacity-50"
                    title="Mark this conversation done. Sales stage and automation stay unchanged."
                  >
                    {isMutating ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <CheckCircle className="h-3 w-3" />
                    )}
                    Resolve
                  </button>
                )}
                {isResolved && onReopen && (
                  <button
                    type="button"
                    onClick={onReopen}
                    disabled={isMutating}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-warning-muted hover:text-warning disabled:opacity-50"
                    title="Reopen thread"
                  >
                    {isMutating ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3 w-3" />
                    )}
                    Reopen
                  </button>
                )}
                {isUnassigned && !isResolved && onAssignSelf && (
                  <button
                    type="button"
                    onClick={onAssignSelf}
                    disabled={isMutating}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent disabled:opacity-50"
                    title="Assign to me"
                  >
                    {isMutating ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <UserPlus className="h-3 w-3" />
                    )}
                    Assign to me
                  </button>
                )}
              </>
            )}
            {actions}
          </div>
          {drawer && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
              aria-label="Close conversation"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
