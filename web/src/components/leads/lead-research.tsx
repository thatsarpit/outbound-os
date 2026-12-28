import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, NotebookPen } from 'lucide-react'
import { api, ApiClientError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth-store'

const fields = [
  ['decisionMaker', 'Decision-maker', 160],
  ['decisionMakerRole', 'Role', 160],
  ['website', 'Website', 1024],
  ['linkedIn', 'LinkedIn URL', 1024],
  ['instagram', 'Instagram URL', 1024],
  ['googleRating', 'Google rating (1–5)', 5],
  ['googleReviewCount', 'Review count', 2147483647],
  ['angle', 'Outreach angle', 600],
  ['competitor', 'Competitor', 160],
  ['competitorGap', 'Competitor gap', 600],
  ['researchNotes', 'Research notes', 5000],
] as const
type Field = (typeof fields)[number][0]
type Research = { version: number } & Partial<Record<Field, string | number | null>>

export function LeadResearch({ id }: { id: number }) {
  const [open, setOpen] = useState(false)
  const scope = useAuthStore((state) => state.dashboardScope)
  const client = useQueryClient()
  const path = '/leads/' + id + '/research'
  const queryKey = ['lead-research', scope, id]
  const query = useQuery({
    queryKey,
    queryFn: () => api.get<Research>(path),
    enabled: open,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    meta: { silent: true },
  })
  const save = useMutation({
    mutationFn: (payload: Research) => api.patch<Research>(path, payload),
    onSuccess: (result) => client.setQueryData(queryKey, result),
    retry: false,
    meta: { silent: true },
  })
  const conflict = save.error instanceof ApiClientError && save.error.status === 409
  const row = query.data
  const style =
    'mt-1 block min-h-10 w-full min-w-0 rounded-md border border-border bg-background px-2 py-2 text-sm text-text-primary'
  return (
    <section className="rounded-lg border border-border bg-surface text-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full items-center gap-2 px-4 py-3 font-medium"
      >
        <NotebookPen size={16} aria-hidden /> Lead research
        <ChevronDown size={16} aria-hidden className={open ? 'ml-auto rotate-180' : 'ml-auto'} />
      </button>
      <div hidden={!open} className="space-y-3 px-4 pb-4">
        <p className="text-xs text-text-secondary">
          For managers and admins. These notes stay separate from the product and outgoing messages.
        </p>
        {query.isError ? (
          <Button type="button" variant="secondary" onClick={() => void query.refetch()}>
            Retry loading research
          </Button>
        ) : !row ? (
          <p role="status">Loading research…</p>
        ) : (
          <form
            key={row.version}
            className="space-y-3"
            autoComplete="off"
            onChange={() => {
              if (save.isSuccess) save.reset()
            }}
            onSubmit={(event) => {
              event.preventDefault()
              if (save.isPending || conflict) return
              const data = new FormData(event.currentTarget)
              const changes: Research = { version: row.version }
              for (const [key] of fields) {
                const text = String(data.get(key) ?? '').trim()
                const value = !text
                  ? null
                  : key === 'googleRating' || key === 'googleReviewCount'
                    ? Number(text)
                    : text
                if (value !== (row[key] ?? null)) changes[key] = value
              }
              if (Object.keys(changes).length > 1) save.mutate(changes)
            }}
          >
            <fieldset disabled={save.isPending} className="grid min-w-0 grid-cols-2 gap-3">
              {fields.map(([key, label, max]) => {
                const numeric = key === 'googleRating' || key === 'googleReviewCount'
                const link = max === 1024
                const props = { name: key, className: style, defaultValue: row[key] ?? '' }
                return (
                  <label
                    key={key}
                    className={`min-w-0 text-xs font-medium text-text-secondary ${numeric ? '' : 'col-span-2'}`}
                  >
                    {label}
                    {key === 'researchNotes' ? (
                      <textarea {...props} maxLength={max} rows={4} />
                    ) : numeric ? (
                      <input
                        {...props}
                        type="number"
                        min={key === 'googleRating' ? 1 : 0}
                        max={max}
                        step={key === 'googleRating' ? 'any' : 1}
                      />
                    ) : (
                      <input
                        {...props}
                        maxLength={max}
                        type={link ? 'url' : 'text'}
                        placeholder={link ? 'https://…' : undefined}
                      />
                    )}
                  </label>
                )
              })}
            </fieldset>
            {save.isError && (
              <p role="alert" className="text-xs text-danger">
                {conflict
                  ? 'Someone updated this record. Copy your edits before reloading.'
                  : 'Could not save research. Check the fields and use full HTTP or HTTPS links.'}
              </p>
            )}
            {conflict ? (
              <Button
                type="button"
                variant="secondary"
                disabled={query.isFetching}
                onClick={async () => {
                  const result = await query.refetch()
                  if (result.isSuccess) save.reset()
                }}
              >
                Reload latest research
              </Button>
            ) : (
              <Button type="submit" pending={save.isPending}>
                Save research
              </Button>
            )}
            {save.isSuccess && (
              <p role="status" className="text-xs text-success">
                Research saved
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  )
}
