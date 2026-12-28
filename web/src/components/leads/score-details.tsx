import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useAuthStore } from '@/stores/auth-store'
import { api } from '@/api/client'

interface Score {
  score: number
  storedScore: number
  factors: { label: string; points: number }[]
}

export function ScoreDetails({ id }: { id: number }) {
  const [open, setOpen] = useState(false)
  const scope = useAuthStore((state) => state.dashboardScope)
  const { data, isError, refetch } = useQuery({
    queryKey: ['score-details', scope, id],
    queryFn: () => api.get<Score>(`/leads/${id}/score`),
    enabled: open,
    retry: false,
    meta: { silent: true },
  })
  return (
    <section className="border-b border-border px-4 py-3 text-xs sm:px-6">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-2 py-1 font-medium"
      >
        How is this score calculated?
        <ChevronDown aria-hidden size={15} className={open ? 'rotate-180' : ''} />
      </button>
      {open &&
        (isError ? (
          <p role="alert">
            Could not load the score.{' '}
            <button className="underline" onClick={() => void refetch()}>
              Try again
            </button>
          </p>
        ) : !data ? (
          <p role="status">Checking score…</p>
        ) : (
          <div className="mt-3 space-y-3">
            <dl className="space-y-2">
              {data.factors.map(({ label, points }) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-text-secondary">{label}</dt>
                  <dd className="font-medium tabular-nums">
                    {points > 0 ? '+' : ''}
                    {points}
                  </dd>
                </div>
              ))}
              <div className="flex justify-between border-t border-border pt-2 font-semibold">
                <dt>Current calculation</dt>
                <dd>{data.score} / 100</dd>
              </div>
            </dl>
            {!data.factors.length && <p>No scoring signals yet.</p>}
            {data.score !== data.storedScore && (
              <p>Saved score · {data.storedScore} / 100. Opening this view leaves it unchanged.</p>
            )}
            <p className="leading-5 text-text-muted">
              The score reflects the lead’s profile, replies and recent activity. The tier tracks
              when the lead was acquired.
            </p>
          </div>
        ))}
    </section>
  )
}
