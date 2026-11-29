export function MobileListSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="divide-y divide-border-subtle overflow-hidden rounded-2xl border border-border bg-surface"
    >
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex min-h-[4.25rem] items-center gap-3 px-3" aria-hidden="true">
          <span className="size-9 shrink-0 rounded-full bg-surface-raised" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-3 w-1/3 rounded bg-surface-raised" />
            <span className="h-2.5 w-2/3 rounded bg-surface-raised" />
          </span>
        </div>
      ))}
    </div>
  )
}

export function MobileConversationSkeleton() {
  return (
    <div className="space-y-3 pt-2" role="status" aria-label="Loading conversation">
      <div className="h-12 w-2/3 rounded-xl bg-surface-raised" aria-hidden="true" />
      <div className="ml-auto h-16 w-3/4 rounded-xl bg-surface-raised" aria-hidden="true" />
      <div className="h-10 w-1/2 rounded-xl bg-surface-raised" aria-hidden="true" />
    </div>
  )
}
