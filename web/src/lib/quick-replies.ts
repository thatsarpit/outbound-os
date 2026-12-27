export const QUICK_REPLIES = [
  'Thanks for reaching out. How can I help?',
  'What quantity do you need, and where should we ship it?',
  'When would you like to receive the order?',
  'What time and time zone work best for a call?',
] as const

export function appendQuickReply(text: string, reply: typeof QUICK_REPLIES[number]) {
  return text + (text && !text.endsWith('\n') ? '\n' : '') + reply
}

export function allowQuickReply(role: string | undefined, channel: string, freeTextAllowed: boolean) {
  return freeTextAllowed && (role === 'agent' || role === 'manager' || role === 'admin') &&
    (channel === 'whatsapp' || channel === 'telegram' || channel === 'imessage')
}
