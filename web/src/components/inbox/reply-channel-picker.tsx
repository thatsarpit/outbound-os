import type { ConversationChannel } from '@/api/types'
import { CHANNELS } from '@/lib/channels'
import { cn } from '@/lib/utils'

const replyLabel = (channel: ConversationChannel) =>
  channel === 'webchat' ? 'Browser chat' : CHANNELS[channel].label

export function ReplyChannelPicker({
  channels, value, onChange, disabled, native,
}: {
  channels: ConversationChannel[]
  value: ConversationChannel
  onChange: (channel: ConversationChannel) => void
  disabled?: boolean
  native?: boolean
}) {
  if (native) {
    return (
      <select aria-label="Reply channel" value={value} disabled={disabled}
        className="h-11 max-w-full rounded-lg bg-surface-raised px-2 text-base"
        onChange={event => onChange(event.target.value as ConversationChannel)}>
        {channels.map(channel => (
          <option key={channel} value={channel}>{replyLabel(channel)}</option>
        ))}
      </select>
    )
  }
  return (
    <div role="group" aria-label="Reply channel" className="flex min-w-0 flex-wrap items-center gap-0.5 rounded-md border border-border bg-surface-raised p-0.5">
      {channels.map(channel => {
        const { icon: Icon, bg, text } = CHANNELS[channel]
        return (
          <button key={channel} type="button" onClick={() => onChange(channel)}
            disabled={disabled} aria-pressed={value === channel}
            className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium transition-colors',
              value === channel ? cn(bg, text) : 'text-text-secondary hover:bg-surface hover:text-text-primary')}>
            <Icon className="size-3.5" aria-hidden="true" />
            {replyLabel(channel)}
          </button>
        )
      })}
    </div>
  )
}
