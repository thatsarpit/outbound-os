import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { leadsApi, type BulkLeadAction, type BulkLeadChange, type BulkLeadReview, type BulkLeadSelection } from '@/api/endpoints/leads'
import { workspaceMembersApi } from '@/api/endpoints/workspace-members'
import { Button, Input } from '@/components/ui'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { invalidateLeadSurfaceQueries } from '@/lib/lead-automation'
import { toast } from '@/stores/toast-store'

const actions: Record<BulkLeadAction, string> = {
  pause: 'Pause outreach',
  resume: 'Resume outreach',
  status: 'Change status',
  assign: 'Assign to a teammate',
  consent: 'Change WhatsApp consent',
  tag: 'Add a tag',
  untag: 'Remove a tag',
  delete: 'Delete leads',
}

const stages = [
  ['new', 'New'], ['contacted', 'Contacted'], ['replied', 'Replied'],
  ['engaged', 'Engaged'], ['closed', 'Closed'],
]
const consent = [
  ['attested', 'Record opt-in'], ['unrecorded', 'Clear recorded opt-in'], ['opted_out', 'Record opt-out'],
]
const selectClass = 'h-10 w-full rounded-md border border-border bg-surface-raised px-3 text-sm text-text-primary'

export function BulkLeadEditor({ selection, count, onClose, onApplied }: {
  selection: BulkLeadSelection
  count: number
  onClose: () => void
  onApplied: () => void
}) {
  const { isEnabled } = useWorkspaceChannels()
  const queryClient = useQueryClient()
  const [action, setAction] = useState<BulkLeadAction>('pause')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [review, setReview] = useState<BulkLeadReview | null>(null)
  const [error, setError] = useState('')
  const deleting = action === 'delete'
  const isTag = action === 'tag' || action === 'untag'
  const needsValue = isTag || ['status', 'assign', 'consent'].includes(action)
  const valid = (!needsValue || Boolean(value.trim())) && (action !== 'consent' || Boolean(reason.trim()))
  const change: BulkLeadChange = { action, value: value === 'unassigned' && action === 'assign' ? null : value, reason }
  const { data: members, isError: membersUnavailable } = useQuery({
    queryKey: ['workspace-members'], queryFn: workspaceMembersApi.list, enabled: action === 'assign',
  })
  const expectedConfirmation = review ? `DELETE ${review.affected}` : ''
  const preview = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      const result = await leadsApi.reviewBulkEdit(selection, change)
      if (!result) throw new Error('Could not review the selected leads.')
      return result
    },
    onSuccess: setReview,
    onError: (cause: Error) => setError(cause.message),
  })
  const apply = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      const result = await leadsApi.applyBulkEdit(selection, change, review!.token, confirmation.trim())
      if (!result) throw new Error('Could not confirm the number of affected leads.')
      return result
    },
    onSuccess: ({ updated }) => {
      invalidateLeadSurfaceQueries(queryClient)
      toast.success(`${updated.toLocaleString()} ${updated === 1 ? 'lead' : 'leads'} ${deleting ? 'deleted' : 'updated'}`)
      onApplied()
    },
    onError: (cause: Error) => {
      setReview(null)
      setConfirmation('')
      setError(cause.message)
    },
  })
  const busy = preview.isPending || apply.isPending

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent size="md" showClose={!busy} className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{review ? 'Review bulk change' : 'Manage selected leads'}</DialogTitle>
          <DialogDescription>
            {(review?.selected ?? count).toLocaleString()} selected
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => {
          event.preventDefault()
          if (busy) return
          if (action === 'consent' && !isEnabled('whatsapp')) {
            setError('This channel has been disabled. Close the editor and select a different action.')
            return
          }
          setError('')
          if (review) {
            if (review.affected && (!deleting || confirmation.trim() === expectedConfirmation)) apply.mutate()
          } else if (valid) preview.mutate()
        }}>
          <DialogBody className="grid gap-4">
            {review ? (
              <>
                <div className="rounded-md border border-border bg-surface-raised p-3">
                  <p className="font-medium">{actions[action]}</p>
                  <p className="mt-1 text-sm text-text-secondary">
                    {review.affected.toLocaleString()} will {deleting ? 'be deleted' : 'change'}
                    {review.unchanged > 0 && ` · ${review.unchanged.toLocaleString()} already match`}
                  </p>
                  {review.samples.length > 0 && (
                    <p className="mt-2 break-words text-sm text-text-muted">{review.samples.map(lead => lead.name).join(', ')}
                      {review.affected > review.samples.length && ' and others'}
                    </p>
                  )}
                </div>
                {review.skipped.length > 0 && (
                  <ul className="grid gap-1 text-sm text-text-secondary">
                    {review.skipped.map(({ reason, count }) => <li key={reason}>{count.toLocaleString()} skipped · {reason}</li>)}
                  </ul>
                )}
                {deleting && review.affected > 0 && (
                  <label className="grid gap-2 text-sm">
                    This permanently removes the selected lead records and their conversation history. Type <strong>{expectedConfirmation}</strong> to confirm.
                    <Input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" />
                  </label>
                )}
              </>
            ) : (
              <>
                <label className="grid gap-1 text-sm">
                  Action
                  <select className={selectClass} value={action} onChange={(event) => {
                    setAction(event.target.value as BulkLeadAction)
                    setValue('')
                    setReason('')
                    setError('')
                  }}>
                    {Object.entries(actions).filter(([key]) => key !== 'consent' || isEnabled('whatsapp')).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                {action === 'status' && (
                  <label className="grid gap-1 text-sm">New status
                    <select className={selectClass} value={value} onChange={event => setValue(event.target.value)}>
                      <option value="">Choose a status</option>
                      {stages.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  </label>
                )}
                {action === 'assign' && (
                  <label className="grid gap-1 text-sm">Teammate
                    <select className={selectClass} value={value} onChange={event => setValue(event.target.value)}>
                      <option value="">Choose a teammate</option>
                      <option value="unassigned">Unassigned</option>
                      {members?.map(member => <option key={member.key} value={member.key}>{member.name}</option>)}
                    </select>
                    {membersUnavailable && <span className="text-text-secondary">The team directory is unavailable.</span>}
                  </label>
                )}
                {isTag && <label className="grid gap-1 text-sm">Tag
                  <Input value={value} onChange={event => setValue(event.target.value)} maxLength={100} />
                </label>}
                {action === 'consent' && (
                  <>
                    <label className="grid gap-1 text-sm">WhatsApp consent
                      <select className={selectClass} value={value} onChange={event => setValue(event.target.value)}>
                        <option value="">Choose a consent status</option>
                        {consent.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                      </select>
                    </label>
                    <label className="grid gap-1 text-sm">{value === 'attested' ? 'Where and when these leads opted in' : 'Reason for the change'}
                      <Input value={reason} onChange={event => setReason(event.target.value)} maxLength={240} />
                    </label>
                    {value === 'attested' && <p className="text-sm text-text-secondary">Only select leads with documented permission. Existing WhatsApp opt-outs are skipped.</p>}
                  </>
                )}
              </>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => {
              if (review) { setReview(null); setConfirmation('') }
              else onClose()
            }}>{review ? 'Back' : 'Cancel'}</Button>
            <Button type="submit" variant={review && deleting ? 'danger' : 'primary'}
              disabled={busy || (review ? !review.affected || (deleting && confirmation.trim() !== expectedConfirmation) : !valid)}>
              {busy ? 'Working…' : review ? deleting ? 'Delete leads' : 'Apply change' : 'Review changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
