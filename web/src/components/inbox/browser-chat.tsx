import { useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Mail, Phone } from 'lucide-react'
import { api, apiFetch, ApiClientError } from '@/api/client'
import { inboxApi } from '@/api/endpoints/inbox'
import type { InboxChannel, InboxThreadDetail } from '@/api/types'
import { Button } from '@/components/ui/button'
import { useOnlineStatus } from '@/hooks/use-online-status'
import { CHANNELS } from '@/lib/channels'
import { buildReplySubject } from '@/lib/email-compose'
import { inboxEmailContext } from '@/lib/email-delivery'
import { useAuthStore } from '@/stores/auth-store'
import { BrowserChatFilePicker, browserChatMessageBody } from './browser-chat-file'
import { canSendWhatsAppFreeText } from './whatsapp-reply-window'

type Invitation = {
  id: number
  widgetKey?: string | null
  visitorEmail?: string | null
  visitorPhone?: string | null
  expiresAt: string
  revokedAt: string | null
}
type ChatList = { chats: Invitation[] }
const isActive = (chat: Invitation) => !chat.revokedAt && Date.parse(chat.expiresAt) > Date.now()
const inviteMessage = 'Let’s continue our conversation here:'

export function BrowserChatComposer({
  thread, transport, transportChoices, senderAccountId, controls, visible, stale, onSent,
}: {
  thread: InboxThreadDetail
  transport: InboxChannel | null
  transportChoices: InboxChannel[]
  senderAccountId: number | null
  controls: ReactNode
  visible: boolean
  stale?: boolean
  onSent?: () => void
}) {
  const scope = useAuthStore(state => state.dashboardScope)
  const online = useOnlineStatus()
  const queryClient = useQueryClient()
  const { leadId } = thread
  const website = thread.source === 'browser_chat_widget'
  const path = `/browser-chats/${leadId}`
  const queryKey = ['browser-chats', scope, leadId]
  const [link, setLink] = useState<{ id: number; url: string } | null>(null)
  const [chosenTransport, setChosenTransport] = useState<InboxChannel>()
  const [copied, setCopied] = useState(false)
  const [confirmReplacement, setConfirmReplacement] = useState(false)
  const linkField = useRef<HTMLInputElement>(null)
  const attempt = useRef<{ context: string; key: string } | null>(null)
  const sending = useRef(false)
  const chats = useQuery({
    queryKey, queryFn: () => api.get<ChatList>(path), enabled: visible, refetchInterval: 15_000,
  })
  const chat = chats.data?.chats.find(item => Boolean(item.widgetKey) === website && isActive(item))
  const inviteUrl = chat?.id === link?.id ? link?.url : undefined
  const requestedTransport = chosenTransport ?? transport
  const handoffChannel = requestedTransport && transportChoices.includes(requestedTransport) ? requestedTransport : transportChoices[0]
  const channelName = CHANNELS[handoffChannel]?.label
  const email = inboxEmailContext(thread, senderAccountId)
  const revise = useMutation({
    networkMode: 'always',
    gcTime: 0,
    mutationFn: (action: 'create' | 'revoke') => {
      if (action === 'create') return api.post<{ chat: Invitation; token: string }>(path, { expectedChatId: chat?.id ?? null })
      if (!chat) throw new Error('This chat is already closed.')
      return api.delete<{ revoked: boolean }>(`${path}/${chat.id}`).then(() => null)
    },
    onSuccess: result => {
      if (result) {
        setLink({ id: result.chat.id, url: `${window.location.origin}/chat#${result.token}` })
        queryClient.setQueryData<ChatList>(queryKey, previous => ({
          chats: [result.chat, ...(previous?.chats.filter(item => item.widgetKey || !isActive(item)) ?? [])],
        }))
      } else if (chat) {
        setLink(null)
        queryClient.setQueryData<ChatList>(queryKey, previous => ({
          chats: previous?.chats.filter(item => item.id !== chat.id) ?? [],
        }))
      }
      setConfirmReplacement(false)
      setCopied(false)
      void queryClient.invalidateQueries({ queryKey })
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey }) },
  })
  const send = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      if (!chat || !inviteUrl || blocked) throw new Error(blocked || 'Create an active invite first.')
      const current = await api.get<ChatList>(path)
      if (!current?.chats.some(item => item.id === chat.id && isActive(item))) {
        void queryClient.invalidateQueries({ queryKey })
        throw new Error('This link expired or was revoked. Create a new invite.')
      }
      if (!handoffChannel) throw new Error('Select a connected channel first.')
      const accountId = handoffChannel === 'email' ? email.accountId : undefined
      const context = JSON.stringify([chat.id, handoffChannel, accountId])
      if (attempt.current?.context !== context) attempt.current = { context, key: crypto.randomUUID() }
      const text = `${inviteMessage}\n${inviteUrl}`
      await inboxApi.send({
        leadId, channel: handoffChannel, text, clientMessageId: attempt.current.key,
        ...(handoffChannel === 'email' ? {
          accountId, body: text,
          subject: email.latestEmail?.subject ? buildReplySubject(email.latestEmail.subject) : 'Continue our conversation',
          replyToMessageId: email.latestEmail?.id,
        } : {}),
      })
      return { chatId: chat.id, channel: handoffChannel }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inbox-thread', leadId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox-threads'] })
      onSent?.()
    },
    onError: error => {
      if (error instanceof ApiClientError && error.code === 'manual_send_failed') attempt.current = null
    },
    onSettled: () => { sending.current = false },
  })
  const blocked = !online ? 'Reconnect to send the invite.'
    : stale ? 'Refresh the conversation before sending the invite.'
      : handoffChannel === 'whatsapp' && !canSendWhatsAppFreeText(thread) ? 'A WhatsApp reply window is required. Choose another channel or copy the link for an approved message.'
        : handoffChannel === 'email' && (!thread.leadEmail || !email.sender) ? 'Choose a conversation email address and an available sender first.'
          : handoffChannel === 'imessage' && !/^\+?[\d\s()-]{7,20}$/.test(thread.leadMobile || '') ? 'This lead has no iMessage phone number.'
            : handoffChannel === 'telegram' && !thread.leadTelegramPeer ? 'This lead has no Telegram contact.'
              : null
  const busy = revise.isPending || send.isPending
  const sentChannel = send.data && send.data.chatId === chat?.id ? send.data.channel : undefined

  return (
    <section aria-label="Browser chat composer"
      className="max-h-[55%] shrink-0 space-y-3 overflow-y-auto overscroll-contain border-t border-border bg-surface px-3 pt-2 pb-[max(.75rem,env(safe-area-inset-bottom))] sm:px-5">
      {controls}
      {chats.isPending && <p role="status" className="text-sm text-text-muted">Checking chat access…</p>}
      {chats.isError && <Button variant="secondary" onClick={() => void chats.refetch()}>Retry loading chat</Button>}
      {chats.isSuccess && !chat && (website
        ? <p className="text-sm text-text-muted">The visitor’s chat session is closed.</p>
        : <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-md text-sm text-text-secondary">Invite this customer to continue here. The link gives them access to a private chat for 24 hours.</p>
            <Button disabled={busy || !online} onClick={() => { send.reset(); revise.mutate('create') }}>Create invite link</Button>
          </div>)}
      {chat && <>
        {website ? (
          <details className="rounded-lg border border-border bg-background px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Visitor access</summary>
            {(chat.visitorEmail || chat.visitorPhone) && (
              <div className="mt-2">
                <p className="text-xs font-medium text-text-secondary">Visitor supplied · unverified</p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 break-all text-sm">
                  {chat.visitorEmail && <span className="inline-flex items-center gap-1.5"><Mail aria-hidden="true" className="size-3.5 shrink-0 text-webchat" />{chat.visitorEmail}</span>}
                  {chat.visitorPhone && <span className="inline-flex items-center gap-1.5"><Phone aria-hidden="true" className="size-3.5 shrink-0 text-webchat" />{chat.visitorPhone}</span>}
                </div>
              </div>
            )}
            <Button size="sm" variant="ghost" className="mt-1" disabled={busy || !online}
              onClick={() => revise.mutate('revoke')}>Revoke visitor access</Button>
          </details>
        ) : <details key={chat.id} open={Boolean(inviteUrl) && !sentChannel ? true : undefined} className="rounded-lg border border-border bg-background px-3 py-2">
          <summary className="cursor-pointer py-1 text-sm font-medium">
            {sentChannel ? `Invite sent via ${CHANNELS[sentChannel].label}` : 'Private invite'}
          </summary>
          <div className="mt-2 space-y-2">
            <p className="text-xs text-text-secondary">Anyone with this link can join until {new Date(chat.expiresAt).toLocaleString()}.</p>
            {inviteUrl ? <>
              <p className="text-sm text-text-secondary">{inviteMessage}</p>
              <div className="flex flex-wrap gap-2">
                <input ref={linkField} aria-label="Invite link" readOnly value={inviteUrl}
                  onFocus={event => event.target.select()} className="min-h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-base" />
                <Button variant="secondary" leftIcon={<Copy className="size-4" aria-hidden="true" />} onClick={() => {
                  void (async () => {
                    try {
                      await navigator.clipboard.writeText(inviteUrl)
                      setCopied(true)
                    } catch {
                      linkField.current?.focus()
                      linkField.current?.select()
                    }
                  })()
                }}>{copied ? 'Copied' : 'Copy link'}</Button>
              </div>
              {!sentChannel && handoffChannel && <>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label="Send invite via" value={handoffChannel} disabled={busy}
                    className="min-h-11 rounded-lg border border-border bg-surface px-2 text-base"
                    onChange={event => { send.reset(); setChosenTransport(event.target.value as InboxChannel) }}>
                    {transportChoices.map(channel => <option key={channel} value={channel}>{CHANNELS[channel].label}</option>)}
                  </select>
                  <Button disabled={busy || !!blocked} onClick={() => {
                    if (sending.current) return
                    sending.current = true
                    send.mutate()
                  }}>
                    {send.isPending ? 'Sending invite…' : handoffChannel === 'email' ? 'Send invite by email' : `Send invite on ${channelName}`}
                  </Button>
                </div>
                {blocked && <p className="text-xs text-text-secondary">{blocked}</p>}
              </>}
            </> : <p className="text-xs text-text-secondary">The original link was shown when this invite was created.</p>}
            {send.error && <p role="alert" className="text-sm text-danger">{send.error.message}</p>}
            <div className="flex flex-wrap gap-2">
              {!inviteUrl && <Button size="sm" variant="secondary" disabled={busy || !online}
                onClick={() => setConfirmReplacement(true)}>Replace link</Button>}
              <Button size="sm" variant="ghost" disabled={busy || !online} onClick={() => revise.mutate('revoke')}>Revoke link</Button>
            </div>
            {confirmReplacement && <div className="space-y-2">
              <p role="status" className="text-sm text-text-secondary">Replacing the link closes the previous guest chat and starts a new one.</p>
              <div className="flex gap-2">
                <Button size="sm" disabled={busy || !online} onClick={() => { send.reset(); revise.mutate('create') }}>Replace invite</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmReplacement(false)}>Cancel</Button>
              </div>
            </div>}
          </div>
        </details>}
        <ChatReply key={chat.id} leadId={leadId} chatId={chat.id}
          disabled={busy || Boolean(stale) || !online} onSent={onSent} />
      </>}
      {revise.error && <p role="alert" className="text-sm text-danger">{revise.error.message}</p>}
    </section>
  )
}

function ChatReply({ leadId, chatId, disabled = false, onSent }: {
  leadId: number; chatId: number; disabled?: boolean; onSent?: () => void
}) {
  const [body, setBody] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const attempt = useRef<{ key: string; content: string; file: File | null } | null>(null)
  const queryClient = useQueryClient()
  const send = useMutation({
    networkMode: 'always',
    mutationFn: (content: string) => {
      if (attempt.current?.content !== content || attempt.current.file !== file) {
        attempt.current = { key: crypto.randomUUID(), content, file }
      }
      return apiFetch(`/browser-chats/${leadId}/${chatId}/messages`, {
        method: 'POST', body: browserChatMessageBody({ content, clientMessageId: attempt.current.key }, file),
      })
    },
    onSuccess: () => {
      attempt.current = null
      setBody('')
      setFile(null)
      onSent?.()
      void queryClient.invalidateQueries({ queryKey: ['inbox-thread', leadId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox-threads'] })
    },
  })
  const busy = disabled || send.isPending
  return (
    <form className="space-y-2" onSubmit={event => {
      event.preventDefault()
      if ((body.trim() || file) && !busy) send.mutate(body.trim())
    }}>
      <textarea aria-label="Browser chat reply" disabled={busy} value={body} maxLength={4000} rows={2}
        onChange={event => setBody(event.target.value)} placeholder="Write a Browser chat reply"
        className="w-full resize-none rounded-lg border border-border bg-background p-3 text-base" />
      <div className="flex items-start justify-between gap-2">
        <BrowserChatFilePicker file={file} onChange={setFile} disabled={busy} />
        <Button type="submit" className="min-h-11 shrink-0" disabled={busy || (!body.trim() && !file)}>
          {send.isPending ? 'Sending…' : 'Send reply'}
        </Button>
      </div>
      {send.error && <p role="alert" className="text-sm text-danger">{send.error.message}</p>}
    </form>
  )
}
