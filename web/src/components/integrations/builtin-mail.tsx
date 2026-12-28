import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LockKeyhole, RefreshCw, TriangleAlert } from 'lucide-react'
import { api, ApiClientError } from '@/api/client'
import { Badge, Button, Switch } from '@/components/ui'
import { workspaceId } from '@/lib/workspace-path'
import { useAuthStore } from '@/stores/auth-store'

const endpoint = '/email/builtin'
const results = {
  pass: ['Passed', 'success'],
  fail: ['Failed', 'danger'],
  unknown: ['Unconfirmed', 'warning'],
} as const
type Setup = {
  available: true
  enabled: boolean
  hostname: string
  ip: string | null
  checks: { label: string; status: keyof typeof results; detail: string }[]
}

async function readSetup(enabled?: boolean) {
  const state =
    enabled === undefined
      ? await api.get<Setup | { available: false }>(endpoint)
      : await api.put<Setup | { available: false }>(endpoint, { enabled })
  if (state?.available === false) return null
  if (
    !state?.available ||
    typeof state.enabled !== 'boolean' ||
    (enabled !== undefined && enabled !== state.enabled) ||
    !Array.isArray(state.checks) ||
    (state.enabled &&
      (typeof state.hostname !== 'string' ||
        (state.ip !== null && typeof state.ip !== 'string'))) ||
    state.checks.some(
      (check) =>
        typeof check?.label !== 'string' ||
        typeof check.detail !== 'string' ||
        !Object.keys(results).includes(check.status),
    )
  )
    throw new Error('Could not confirm mail setup.')
  return state
}

export function BuiltinMail() {
  const scope = useAuthStore((state) => state.dashboardScope)
  const client = useQueryClient()
  const queryKey = ['builtin-mail', workspaceId, scope]
  const status = useQuery({
    queryKey,
    queryFn: () => readSetup(),
    refetchOnWindowFocus: false,
    retry: false,
    meta: { silent: true },
  })
  const save = useMutation({
    mutationFn: (enabled: boolean) => readSetup(enabled),
    onSuccess: (state) => client.setQueryData(queryKey, state),
    retry: false,
    meta: { silent: true },
  })

  const state = status.data
  if (
    status.isPending ||
    state === null ||
    (status.error instanceof ApiClientError && status.error.status === 404)
  )
    return null
  if (!state || status.isError || save.isError)
    return (
      <div role="alert" className="rounded-lg border border-border bg-surface p-4 text-sm">
        Could not confirm built-in mail settings. Reload them before changing setup.{' '}
        <Button
          variant="secondary"
          size="sm"
          pending={status.isFetching}
          onClick={() => {
            save.reset()
            void status.refetch()
          }}
        >
          Reload settings
        </Button>
      </div>
    )

  const passed = state.checks.filter((check) => check.status === 'pass').length
  return (
    <section
      aria-labelledby="builtin-mail-title"
      className="space-y-4 rounded-lg border border-border bg-surface p-5 text-sm shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold" id="builtin-mail-title">
            Built-in mail server
          </h2>
          <Badge variant="accent">Beta</Badge>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          {save.isPending ? 'Saving…' : state.enabled ? 'Setup on' : 'Setup off'}
          <Switch
            aria-label="Enable built-in mail setup"
            checked={state.enabled}
            disabled={status.isFetching || save.isPending}
            onCheckedChange={(enabled) => save.mutate(enabled)}
          />
        </label>
      </div>
      <p className="flex gap-2 text-text-secondary">
        <LockKeyhole aria-hidden className="mt-0.5 size-4 shrink-0" />
        Setup only. Built-in delivery stays locked until the server, domain and mailbox are
        verified. Existing senders are unchanged.
      </p>
      <p className="flex gap-2 rounded-md border border-warning/30 bg-warning-muted p-3 text-xs leading-5">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />A shared IP
        ties your mail reputation to the app server. Use a dedicated IP and warm up new mailboxes
        gradually.
      </p>
      {state.enabled && (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 break-words">
              <p className="font-medium" role="status">
                {state.checks.length
                  ? `${passed} of ${state.checks.length} server checks passed`
                  : 'No server checks confirmed'}
              </p>
              <p className="text-xs text-text-secondary">
                {state.hostname || 'Hostname missing'} · {state.ip || 'Public IP unconfirmed'}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="size-3.5" aria-hidden />}
              pending={status.isFetching}
              pendingLabel="Checking…"
              disabled={save.isPending}
              onClick={() => void status.refetch()}
            >
              Recheck
            </Button>
          </div>
          <ul className="divide-y divide-border">
            {state.checks.map((check) => (
              <li key={check.label} className="flex items-start gap-3 py-3 last:pb-0">
                <div className="min-w-0 flex-1 break-words">
                  <p className="font-medium">{check.label}</p>
                  <p className="mt-1 text-xs leading-5 text-text-secondary">{check.detail}</p>
                </div>
                <Badge variant={results[check.status][1]}>{results[check.status][0]}</Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
