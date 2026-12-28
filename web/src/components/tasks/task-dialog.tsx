import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { tasksApi, type TeamTaskRow } from '@/api/endpoints/tasks'
import { workspaceWallTimeToUtc } from '@/lib/mobile-workspace-time'
import { taskDateInput, taskDuePreset } from '@/lib/task-date'
import { toast } from '@/stores/toast-store'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export function TaskDialog({
  editing,
  timezone,
  canEdit,
  onSaved,
  onClose,
}: {
  editing: TeamTaskRow | null
  timezone: string
  canEdit: boolean
  onSaved: () => void
  onClose: () => void
}) {
  const [saving, setSaving] = useState(false)
  return (
    <Dialog
      open={Boolean(editing)}
      onOpenChange={(open) => {
        if (!open && !saving) onClose()
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Edit follow-up</DialogTitle>
          <DialogDescription>Update its next action and due time in {timezone}.</DialogDescription>
        </DialogHeader>
        {editing && (
          <TaskEditor
            key={editing.id + timezone}
            task={editing}
            timezone={timezone}
            canEdit={canEdit}
            onSaving={setSaving}
            onSaved={() => {
              onSaved()
              onClose()
            }}
            onCancel={() => onClose()}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function TaskEditor({
  task,
  timezone,
  canEdit,
  onSaved,
  onSaving,
  onCancel,
}: {
  task: TeamTaskRow
  timezone: string
  canEdit: boolean
  onSaved: () => void
  onSaving: (saving: boolean) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(task.title)
  const [initialDueAt] = useState(() => taskDateInput(task.dueAt, timezone))
  const [dueAt, setDueAt] = useState(initialDueAt)
  const [error, setError] = useState('')
  const save = useMutation({
    networkMode: 'always',
    retry: false,
    onMutate: () => onSaving(true),
    onSettled: () => onSaving(false),
    mutationFn: () => {
      if (!canEdit) throw new Error('Reconnect before saving this follow-up.')
      return tasksApi.update(task.leadId, task.id, {
        ...(title.trim() === task.title ? {} : { title: title.trim() }),
        ...(dueAt === initialDueAt
          ? {}
          : { dueAt: dueAt ? workspaceWallTimeToUtc(dueAt, timezone) : null }),
      })
    },
    onSuccess: () => {
      toast.success('Follow-up updated')
      onSaved()
    },
    onError: (cause: Error) => setError(cause.message),
  })
  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    save.mutate()
  }
  return (
    <form onSubmit={submit}>
      <DialogBody className="space-y-4">
        <label className="block text-xs font-medium text-text-secondary">
          Next action
          <input
            autoFocus
            className="mt-1 min-h-11 w-full rounded-md border border-border bg-surface px-3 text-base text-text-primary focus:outline-none focus:ring-2 focus:ring-focus sm:text-sm"
            value={title}
            maxLength={500}
            required
            disabled={save.isPending}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="block text-xs font-medium text-text-secondary">
          Due date and time
          <input
            className="mt-1 min-h-11 w-full rounded-md border border-border bg-surface px-3 text-base text-text-primary focus:outline-none focus:ring-2 focus:ring-focus sm:text-sm"
            type="datetime-local"
            value={dueAt}
            disabled={save.isPending}
            onChange={(event) => setDueAt(event.target.value)}
          />
          <span className="mt-1 block text-xs font-normal text-text-muted">
            {timezone}. Clear this field to remove the due date.
          </span>
        </label>
        {!task.done && (
          <div role="group" aria-label="Quick due times" className="flex flex-wrap gap-2">
            {(
              [
                ['hour', 'In 1 hour'],
                ['tomorrow', 'Tomorrow 9 AM'],
                ['monday', 'Next Monday 9 AM'],
              ] as const
            ).map(([preset, label]) => (
              <Button
                key={preset}
                type="button"
                variant="secondary"
                size="sm"
                disabled={!canEdit || save.isPending}
                onClick={() => {
                  setError('')
                  setDueAt(taskDuePreset(preset, timezone))
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs leading-5 text-danger">
            {error}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={onCancel} disabled={save.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          pending={save.isPending}
          pendingLabel="Saving…"
          disabled={!title.trim() || !canEdit || (title.trim() === task.title && dueAt === initialDueAt)}
        >
          Save follow-up
        </Button>
      </DialogFooter>
    </form>
  )
}
