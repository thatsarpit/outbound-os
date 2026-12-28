import { useOutreachChannels } from '@/hooks/use-outreach-channels'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowLeft, Copy, Mail, MessageSquare, Plus, Trash2, Workflow } from 'lucide-react'
import { api, apiFetch, ApiClientError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'
import { useOnlineStatus } from '@/hooks/use-online-status'
import { StepEditor } from '@/components/sequences/step-editor'
import { SequenceReview } from '@/components/sequences/sequence-review'
import { SequencePreview } from '@/components/sequences/sequence-preview'
import { blankPlan, planIssues, sequenceChannels, sequenceAvailable, type SequencePlan, type SequenceDraft } from '@/lib/sequences'
import { toast } from '@/stores/toast-store'

type Edit = { plan: SequencePlan; original?: SequenceDraft; dirty: boolean }
type Action = 'delete' | 'save' | 'copy'

export default function SequenceDrafts() {
  const { dashboardScope, user } = useAuthStore()
  if (user?.role !== 'admin' && user?.role !== 'manager')
    return <p>Manager access is required to open sequence drafts.</p>
  return <DraftWorkspace key={dashboardScope} scope={dashboardScope} />
}

function DraftWorkspace({ scope }: { scope: string }) {
  const { campaigns, loading, error } = useOutreachChannels()
  const channels = sequenceChannels(campaigns)
  const client = useQueryClient()
  const online = useOnlineStatus()
  const [edit, setEdit] = useState<Edit | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const key = ['sequence-drafts', scope]
  const list = useQuery({
    queryKey: key,
    queryFn: async () => {
      const response = await api.get<{ drafts: SequenceDraft[] }>('/sequences')
      if (!response || !Array.isArray(response.drafts)) throw new Error('Draft list unavailable.')
      return response.drafts
    },
    retry: false,
    meta: { silent: true },
  })
  const write = useMutation({
    mutationFn: async ({ action, plan, original }: Edit & { action: Action }) => {
      if (!online) throw new Error('Reconnect to save changes.')
      if (action === 'delete') {
        if (!original) throw new Error('Missing draft.')
        const result = await apiFetch<{ ok: boolean }>('/sequences/' + original.id, {
          method: 'DELETE',
          body: JSON.stringify({ version: original.version }),
        })
        if (!result?.ok) throw new Error('Could not confirm deletion.')
        return null
      }
      const name = plan.name.trim()
      const data = {
        name:
          action === 'copy' && name === original?.name
            ? name.slice(0, 113).trimEnd() + ' (copy)'
            : name,
        steps: plan.steps,
      }
      const saved =
        original && action === 'save'
          ? await api.patch<SequenceDraft>('/sequences/' + original.id, {
              ...data,
              version: original.version,
            })
          : await api.post<SequenceDraft>('/sequences', data)
      if (!saved?.id || !Array.isArray(saved.steps))
        throw new Error('Could not confirm the save. Check the draft list before retrying.')
      return saved
    },
    onSuccess: (draft, { original, action }) => {
      client.setQueryData<SequenceDraft[]>(key, (prev) => {
        const others = (prev ?? []).filter((row) => row.id !== (draft?.id ?? original?.id))
        return draft ? [draft, ...others] : others
      })
      void client.invalidateQueries({ queryKey: key })
      setEdit(
        draft
          ? { plan: { name: draft.name, steps: draft.steps }, original: draft, dirty: false }
          : null,
      )
      setShowErrors(false)
      toast.success(action === 'delete' ? 'Draft deleted' : 'Sequence draft saved')
    },
    onError: () => void client.invalidateQueries({ queryKey: key }),
    networkMode: 'always',
    retry: false,
    meta: { silent: true },
  })
  const dirty = edit?.dirty
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const help =
    scope === 'demo'
      ? 'Sample changes reset on reload.'
      : 'Only workspace managers and admins can open these drafts.'
  const busy = write.isPending
  if (!edit)
    return (
      <div className="space-y-5">
        <Link
          to="/campaigns"
          className="inline-flex items-center gap-2 text-sm text-text-secondary"
        >
          <ArrowLeft size={16} /> Campaigns
        </Link>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">Sequence drafts</h1>
            <p className="mt-1 max-w-xl text-sm text-text-secondary">
              Plan follow-ups with your connected senders. Save first, then review leads and delivery
              options. {help}
            </p>
          </div>
          <Button
            disabled={!online || !list.data || !channels.length}
            onClick={() => {
              write.reset()
              if (!channels.length) return
              setEdit({ plan: blankPlan(channels[0]), dirty: false })
            }}
            leftIcon={<Plus size={16} />}
          >
            New sequence
          </Button>
        </header>
        {online && !channels.length && <p role="status" className="text-sm text-text-secondary">
          {loading ? 'Checking senders…' : error ? 'Unable to check senders.' :
            <Link className="text-accent" to="/settings/channels">Connect a sender to create a sequence</Link>}
        </p>}
        {!online && <p role="status">Reconnect to edit sequence drafts.</p>}
        {list.isError ? (
          <div role="alert">
            Could not load sequences.{' '}
            <button className="underline" onClick={() => void list.refetch()}>
              Try again
            </button>
          </div>
        ) : !list.data ? (
          <p role="status">Loading sequence drafts…</p>
        ) : !list.data.length ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center">
            <Workflow className="mx-auto mb-3 text-accent" aria-hidden />
            <h2 className="font-medium">Plan your first follow-up</h2>
            <p className="mt-1 text-sm text-text-secondary">
              Start with a message, add a delay, then preview the next step with sample contact
              details.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {list.data.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-surface-raised"
                  onClick={() => {
                    write.reset()
                    setEdit({
                      plan: { name: row.name, steps: row.steps },
                      original: row,
                      dirty: false,
                    })
                  }}
                >
                  <div className="min-w-0">
                    <h2 className="break-words font-medium">{row.name}</h2>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                      {row.steps.length} {row.steps.length === 1 ? 'step' : 'steps'} ·{' '}
                      {row.steps.map((step, i) =>
                        !channels.includes(step.channel) ? (
                          <span key={i}>Unavailable</span>
                        ) : step.channel === 'email' ? (
                          <Mail key={i} size={15} aria-label="Email" />
                        ) : (
                          <MessageSquare key={i} size={15} aria-label="WhatsApp" />
                        ),
                      )}
                    </div>
                  </div>
                  <span className="text-xs text-text-secondary">
                    Updated {new Date(row.updatedAt).toLocaleDateString()} · Open draft →
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  const { plan, original } = edit
  const available = sequenceAvailable(plan, channels)
  const issues = available ? planIssues(plan) : ['Select a connected channel for every step.']
  const conflict =
    write.error instanceof ApiClientError &&
    [404, 409].includes(write.error.status) &&
    write.error.code !== 'active_sequence_reviews'
  const change = (patch: Partial<SequencePlan>) => {
    setEdit({ ...edit, plan: { ...plan, ...patch }, dirty: true })
    if (!conflict && write.isError) write.reset()
  }
  function submit(action: Action) {
    if (!edit || busy || !online) return
    if (action === 'delete') {
      if (
        !original ||
        !window.confirm(
          'Delete the saved draft “' +
            original.name +
            '” including its review history and any unsaved edits?',
        )
      )
        return
    } else if (issues.length) {
      setShowErrors(true)
      return
    }
    write.mutate({ ...edit, action })
  }
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <button
          className="inline-flex min-h-10 items-center gap-2 text-sm text-text-secondary"
          disabled={busy}
          onClick={() => {
            if (!dirty || window.confirm('Discard unsaved changes?')) {
              setReviewing(false)
              setEdit(null)
              setShowErrors(false)
              write.reset()
            }
          }}
        >
          <ArrowLeft size={16} /> Sequence drafts
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {original && (
            <Button
              variant={reviewing ? 'secondary' : 'primary'}
              disabled={busy || dirty}
              onClick={() => setReviewing(!reviewing)}
            >
              {reviewing ? 'Back to editor' : 'Review leads'}
            </Button>
          )}
          {original && !reviewing && (
            <>
              <Button
                aria-label="Delete draft"
                disabled={!online || busy || conflict}
                variant="ghost"
                onClick={() => submit('delete')}
              >
                <Trash2 size={16} />
              </Button>
              <Button
                variant="secondary"
                leftIcon={<Copy size={15} />}
                disabled={!online || busy || !available}
                onClick={() => submit('copy')}
              >
                Save a copy
              </Button>
            </>
          )}
          {!reviewing && (
            <Button disabled={!dirty || !online || busy || conflict || !available} onClick={() => submit('save')}>
              {busy ? 'Working…' : 'Save draft'}
            </Button>
          )}
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 break-words text-xl font-semibold">
          {reviewing ? original?.name : original ? 'Edit sequence' : 'New sequence'}
        </h1>
        <span role="status" className="text-xs font-medium text-text-secondary">
          {!online
            ? 'Offline · reconnect to save'
            : dirty
              ? 'Unsaved changes'
              : original
                ? 'Saved · revision ' + original.version
                : 'Draft only'}
        </span>
      </div>
      <p className="text-sm text-text-secondary">
        {reviewing
          ? scope === 'demo'
            ? 'Sample consent and delays only. Try Priya Nair. Reload to reset.'
            : 'Times use estimated local hours for each lead. Refresh to check for replies and opt-outs.'
          : 'Plan up to 12 steps. Save before selecting leads for review. ' + help}
      </p>
      {write.error && (
        <p role="alert" className="rounded-lg border border-danger p-3 text-sm text-danger">
          {write.error.message} {conflict && 'Save a copy to keep your edits, or reopen the draft.'}
        </p>
      )}
      {showErrors && issues.length > 0 && (
        <ul
          role="alert"
          className="space-y-1 rounded-lg border border-danger p-3 text-sm text-danger"
        >
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {reviewing && original ? (
        <SequenceReview key={String(available)} draft={original} available={available} />
      ) : (
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <label className="block text-sm font-medium">
              Sequence name
              <input
                value={plan.name}
                onChange={(e) => change({ name: e.target.value })}
                disabled={busy}
                maxLength={120}
                placeholder="e.g. Follow up after a quote"
                className="mt-1.5 block min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-base font-normal sm:text-sm"
              />
            </label>
            <StepEditor
              key={original?.id ?? 'new'}
              steps={plan.steps}
              channels={channels}
              disabled={busy}
              onChange={(steps) => change({ steps })}
            />
          </div>
          <aside className="min-w-0">
            {available ? <SequencePreview steps={plan.steps} /> : (
              <p role="status" className="rounded-lg border border-border p-4 text-sm text-text-secondary">
                {loading ? 'Checking senders…' : <>Choose a connected channel for each step to preview and save.
                  {' '}<Link className="text-accent" to="/settings/channels">Manage channels</Link></>}
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
