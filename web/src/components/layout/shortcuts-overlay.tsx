import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

type ShortcutRow = { keys: string[]; description: string }
type ShortcutSection = { title: string; items: ShortcutRow[] }

const GLOBAL_SHORTCUTS: ShortcutSection[] = [
  {
    title: 'Global',
    items: [
      { keys: ['⌘ / Ctrl', 'K'], description: 'Open global search' },
      { keys: ['Esc'], description: 'Close the active dialog or menu' },
    ],
  },
  {
    title: 'Navigation',
    items: [
      { keys: ['g', 'o'], description: 'Go to Overview' },
      { keys: ['g', 'i'], description: 'Go to Inbox' },
      { keys: ['g', 'l'], description: 'Go to Leads' },
      { keys: ['g', 'c'], description: 'Go to Campaigns' },
      { keys: ['g', 'p'], description: 'Go to Pipeline' },
      { keys: ['g', 'a'], description: 'Go to Analytics' },
    ],
  },
]

export function ShortcutsOverlay({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <div className="px-6 pt-6">
          <DialogTitle className="text-lg tracking-tight">Keyboard shortcuts</DialogTitle>
          <DialogDescription className="mt-1">These shortcuts are available outside text fields.</DialogDescription>
        </div>
        <div className="space-y-6 px-6 pb-6 pt-4">
          {GLOBAL_SHORTCUTS.map((section) => (
            <section key={section.title}>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">
                {section.title}
              </h3>
              <ul className="mt-3 space-y-2">
                {section.items.map((row) => (
                  <li
                    key={row.description}
                    className="flex items-center justify-between gap-4 text-sm"
                  >
                    <span className="text-text-secondary">{row.description}</span>
                    <span className="flex items-center gap-1">
                      {row.keys.map((k, i) => (
                        <Kbd key={i}>{k}</Kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-border bg-surface-raised px-1.5 font-mono text-[11px] font-medium text-text-secondary shadow-sm">
      {children}
    </kbd>
  )
}
