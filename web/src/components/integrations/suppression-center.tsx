import { useWorkspaceChannels } from '@/hooks/use-workspace-channels'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useAuthStore } from '@/stores/auth-store'

type Contact = {
  id: number
  name: string
  email: string | null
  status: string | null
  verificationReason?: string
  emailOptOut: boolean
  whatsappOptOut: boolean
}
type Page = { available: boolean; page: number; pages: number; total: number; items: Contact[] }
type Review = { email: string; count: number; token: string }
const filters = {
  blocked: 'All suppressions',
  verification: 'Email verification holds',
  bounced: 'Bounced',
  complained: 'Complained',
  unsubscribed: 'Unsubscribed',
  suppressed: 'Suppressed',
  'opt-out': 'Email opt-outs',
  whatsapp: 'WhatsApp opt-out tags',
  all: 'All contacts',
}
const endpoint = '/email/suppressions'

export function SuppressionCenter() {
  const scope = useAuthStore((s) => s.dashboardScope)
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const { isEnabled } = useWorkspaceChannels()
  const showWhatsApp = isEnabled('whatsapp')
  const [selected, setFilter] = useState('blocked')
  const filter = selected === 'whatsapp' && !showWhatsApp ? 'blocked' : selected
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [review, setReview] = useState<(Review & { id: number }) | null>(null)
  const list = useQuery({
    queryKey: ['suppression-center', scope, filter, query, page],
    queryFn: async () => {
      const params = new URLSearchParams({ filter, q: query, page: String(page) })
      const data = await api.get<Page>(endpoint + '?' + params)
      if (!data || typeof data.available !== 'boolean')
        throw new Error('Could not load suppressions.')
      return data
    },
    retry: false,
    meta: { silent: true },
  })
  const preview = useMutation({
    mutationFn: async (id: number) => {
      const result = await api.get<Review>(endpoint + '/' + id + '/preview')
      if (!result?.token) throw new Error('Could not review this address.')
      return { ...result, id }
    },
    onSuccess: setReview,
    meta: { silent: true },
  })
  const save = useMutation({
    mutationFn: async (entry: Review & { id: number }) => {
      const result = await api.post<{ count: number }>(endpoint + '/' + entry.id + '/opt-out', {
        confirm: true,
        token: entry.token,
      })
      if (!result?.count) throw new Error('Refresh to check the opt-out.')
      return result.count
    },
    onSuccess: async () => {
      setReview(null)
      await client.invalidateQueries({ queryKey: ['suppression-center', scope] })
    },
    meta: { silent: true },
  })
  if (list.data?.available === false || (!list.data && list.isPending && !open)) return null
  const busy = preview.isPending || save.isPending
  return (
    <section className="min-w-0 rounded-xl border border-border bg-surface p-4 text-sm">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 font-semibold"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        Suppression center{' '}
        <ChevronDown className={open ? 'size-4 rotate-180' : 'size-4'} aria-hidden />
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-5 text-text-secondary">
            Review email blocks{showWhatsApp ? ' and WhatsApp opt-out tags' : ''}. Select All contacts to record a new email
            opt-out. This action applies to everyone sharing an address.
          </p>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setQuery(search.trim())
              setPage(1)
              if (query === search.trim() && page === 1) void list.refetch()
            }}
          >
            <select
              aria-label="Suppression filter"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value)
                setPage(1)
              }}
              className="h-9 max-w-full rounded-md border border-border bg-surface px-2"
            >
              {Object.entries(filters).filter(([key]) => key !== 'whatsapp' || showWhatsApp).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <Input
              type="text"
              aria-label="Search by name"
              placeholder="Search name or email"
              maxLength={100}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-w-32 flex-1"
            />
            <Button type="submit" variant="secondary" disabled={list.isFetching}>
              Search
            </Button>
          </form>
          {save.isSuccess && (
            <p role="status">
              Recorded email opt-out for {save.data} {save.data === 1 ? 'contact' : 'contacts'}.
            </p>
          )}
          {preview.error && (
            <p role="alert" className="text-danger">
              {preview.error.message}
            </p>
          )}
          {list.isError ? (
            <p role="alert">Could not load contacts. Try Search again.</p>
          ) : list.data ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                <span>
                  {list.data.total} {list.data.total === 1 ? 'contact' : 'contacts'}
                </span>
                {(list.data.pages > 1 || page > 1) && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={page === 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Previous
                    </Button>
                    {page} / {list.data.pages}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={page >= list.data.pages}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </div>
              {!list.data.items.length && <p>No matching contacts.</p>}
              <ul className="divide-y divide-border">
                {list.data.items.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <p className="font-medium">{row.name}</p>
                      <p className="text-xs text-text-secondary">
                        {row.email || 'No email address'}
                      </p>
                      <p className="mt-1 text-xs">
                        {[
                          row.verificationReason && 'Verification hold · ' + row.verificationReason.replace(/_/g, ' '),
                          row.status && 'Email ' + row.status,
                          row.emailOptOut && 'Email opt-out',
                          row.whatsappOptOut && (showWhatsApp ? 'WhatsApp opt-out' : 'Opted out of another channel'),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    {row.email && !row.emailOptOut && (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={'Opt out ' + row.email}
                        disabled={busy}
                        onClick={() => {
                          save.reset()
                          preview.mutate(row.id)
                        }}
                      >
                        Opt out email
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p role="status">Loading contacts…</p>
          )}
        </div>
      )}
      <Dialog
        open={!!review}
        onOpenChange={(value) => {
          if (!value && !save.isPending) setReview(null)
        }}
      >
        {review && (
          <DialogContent className="space-y-4 p-5" size="sm" showClose={!save.isPending}>
            <DialogTitle>Record an email opt-out?</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              Block email to {review.email} and cancel queued emails for {review.count} matching{' '}
              {review.count === 1 ? 'contact' : 'contacts'}. This action cannot be undone here.
            </DialogDescription>
            {save.error && (
              <p role="alert" className="text-sm text-danger">
                {save.error.message}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={save.isPending} onClick={() => setReview(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                pending={save.isPending}
                disabled={save.isError}
                onClick={() => save.mutate(review)}
              >
                Confirm email opt-out
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  )
}
