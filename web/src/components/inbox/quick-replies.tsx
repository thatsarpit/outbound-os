import { MessageSquarePlus } from 'lucide-react'
import type { InboxChannel } from '@/api/types'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { allowQuickReply, appendQuickReply, QUICK_REPLIES } from '@/lib/quick-replies'
import { useAuthStore } from '@/stores/auth-store'

export function QuickReplies({ channel, allowed, text, onChange }: {
  channel: InboxChannel
  allowed: boolean
  text: string
  onChange: (value: string) => void
}) {
  const role = useAuthStore(state => state.user?.role)
  if (!allowQuickReply(role, channel, allowed)) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-text-secondary hover:bg-surface-raised sm:min-h-8 sm:text-xs"
      >
        <MessageSquarePlus aria-hidden="true" className="size-4" />
        Quick replies
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top" collisionPadding={8}
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto"
      >
        <DropdownMenuLabel className="text-xs text-text-muted">
          Add to draft, then edit before sending
        </DropdownMenuLabel>
        {QUICK_REPLIES.map(reply => (
          <DropdownMenuItem key={reply} className="min-h-11 cursor-pointer"
            onSelect={() => onChange(appendQuickReply(text, reply))}>
            {reply}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
