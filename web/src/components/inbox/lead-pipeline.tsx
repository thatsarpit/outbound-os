import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { leadsApi } from '@/api/endpoints/leads'
import type { Lead } from '@/api/types'
import { Button } from '@/components/ui/button'
import { useOnlineStatus } from '@/hooks/use-online-status'
import { invalidateLeadSurfaceQueries } from '@/lib/lead-automation'
import { inboxStageOptions } from '@/lib/pipeline-data'
import { useAuthStore } from '@/stores/auth-store'
import { toast } from '@/stores/toast-store'

type Context = Pick<Lead, 'id' | 'status' | 'tags'>
const field = 'mt-1 block w-full rounded-md border border-border bg-surface px-2 py-2 text-sm text-text-primary'

export function LeadPipeline({ lead }: { lead: Context }) {
  const client = useQueryClient()
  const role = useAuthStore(state => state.user?.role)
  const online = useOnlineStatus()
  const editor = role === 'agent' || role === 'manager' || role === 'admin'
  const [draft, setDraft] = useState<{ original: Context; status: Context['status']; tags: string } | null>(null)
  const choices = inboxStageOptions(lead.status)
  const changed = draft && (draft.original.status !== lead.status || draft.original.tags !== lead.tags)
  const save = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      if (!editor || !online || !draft || changed || draft.original.id !== lead.id) {
        throw new Error('Reopen the editor to review the latest lead.')
      }
      const updated = await leadsApi.updateLead(lead.id, {
        expectedStatus: lead.status,
        expectedTags: lead.tags ?? null,
        ...(draft.status !== lead.status && { status: draft.status }),
        ...(draft.tags !== (lead.tags ?? '') && { tags: draft.tags.trim() || null }),
      })
      if (updated?.id !== lead.id) throw new Error('Could not confirm the lead update.')
    },
    onSuccess: () => {
      setDraft(null)
      toast.success('Lead updated')
    },
    onSettled: async () => {
      invalidateLeadSurfaceQueries(client)
      await Promise.all([['lead', lead.id], ['lead-detail', lead.id], ['inbox-thread', lead.id], ['mobile-leads']]
        .map(queryKey => client.invalidateQueries({ queryKey })))
    },
  })
  const tags = (lead.tags ?? '').split(',').map(tag => tag.trim()).filter(Boolean)
  return (
    <section aria-label="Pipeline and tags" className="space-y-2 text-xs text-text-secondary">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">Pipeline and tags</h3>
        {editor && !draft && (
          <button type="button" aria-label="Edit pipeline stage and tags" disabled={!online || save.isPending}
            className="rounded px-2 py-2 font-medium text-accent hover:bg-surface-raised disabled:opacity-50"
            onClick={() => {
              save.reset()
              setDraft({ original: lead, status: lead.status, tags: lead.tags ?? '' })
            }}>Edit</button>
        )}
      </div>
      {editor && draft ? (
        <form className="space-y-3" onSubmit={event => {
          event.preventDefault()
          if (!save.isPending && !changed && online) save.mutate()
        }}>
          <label className="block">Pipeline stage
            <select aria-label="Pipeline stage" className={field} disabled={!online || save.isPending || !choices.length} value={draft.status}
              onChange={event => setDraft({ ...draft, status: event.target.value as Context['status'] })}>
              <option value={lead.status}>{lead.status.replace(/_/g, ' ')}</option>
              {choices.map(stage => <option key={stage.key} value={stage.key}>{stage.label}</option>)}
            </select>
          </label>
          {draft.status !== lead.status && <p>This stage stops automated follow-ups. The inbox state stays unchanged.</p>}
          <label className="block">Tags
            <textarea aria-label="Tags" className={field} rows={3} disabled={!online || save.isPending} value={draft.tags}
              onChange={event => setDraft({ ...draft, tags: event.target.value })} />
          </label>
          <p>Separate tags with commas. Manage consent in Leads.</p>
          {changed ? <p role="alert">This lead changed. Cancel and reopen to review the latest details.</p>
            : save.error && <p role="alert">{save.error.message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" pending={save.isPending} disabled={!online || !!changed ||
              (draft.status === lead.status && draft.tags.trim() === (lead.tags ?? '').trim())}>Save changes</Button>
            <Button type="button" size="sm" variant="ghost" disabled={save.isPending} onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <>
          <p className="capitalize">{lead.status.replace(/_/g, ' ')}</p>
          <div className="flex flex-wrap gap-1">
            {tags.length ? tags.map((tag, index) => (
              <span key={index} className="max-w-full break-words rounded-md bg-surface-raised px-2 py-1">{tag}</span>
            )) : 'No tags'}
          </div>
        </>
      )}
    </section>
  )
}
