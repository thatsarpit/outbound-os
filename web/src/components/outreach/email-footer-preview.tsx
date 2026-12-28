import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { outreachFooterPreview } from '@/lib/outreach-footer'
import { workspaceId } from '@/lib/workspace-path'
import { useAuthStore } from '@/stores/auth-store'

export function EmailFooterPreview() {
  const scope = useAuthStore((state) => state.dashboardScope)
  const canView = useAuthStore((state) => state.isManagerOrAbove())
  const demo = scope === 'demo'
  const query = useQuery({
    queryKey: ['outreach-footer', workspaceId, scope],
    enabled: canView && !demo,
    queryFn: async () => {
      const preview = outreachFooterPreview(await api.get<unknown>('/email/outreach-footer'))
      if (!preview) throw new Error('Invalid email footer settings.')
      return preview
    },
    retry: false,
    staleTime: 30_000,
    meta: { silent: true },
  })

  if (!canView && !demo) return null
  const preview = query.data
  return (
    <section
      aria-label="Email footer preview"
      className="mt-3 min-w-0 space-y-1.5 border-t border-border pt-3 text-xs leading-5 text-text-secondary"
    >
      <p className="font-medium text-text-primary">Email footer</p>
      {demo ? (
        <p>In your workspace, check the postal address and unsubscribe link before sending.</p>
      ) : query.isPending ? (
        <p role="status">Checking footer settings…</p>
      ) : query.isError || !preview ? (
        <p>
          Could not check footer settings.{' '}
          <button
            type="button"
            disabled={query.isFetching}
            className="underline underline-offset-2"
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </p>
      ) : preview.mode === 'manual' ? (
        <p>
          Automatic footer unavailable. Include a postal address and an unsubscribe link in each
          email.
        </p>
      ) : (
        <>
          <div className="rounded-md border border-border bg-surface px-3 py-2">
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{preview.postal}</p>
            <span className="font-medium text-text-primary">Unsubscribe</span>
          </div>
          <p>
            Missing footer details are added when you send.{' '}
            {preview.mode === 'one-click'
              ? 'Each recipient gets a personal link. Supported mail apps also offer one-click unsubscribe.'
              : 'The link opens your workspace’s unsubscribe page.'}
          </p>
        </>
      )}
    </section>
  )
}
