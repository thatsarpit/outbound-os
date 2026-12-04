/** A rendered conversation in the focused window can acknowledge its newest message. */
export function canAcknowledgeConversation(
  page: Pick<Document, 'visibilityState' | 'hasFocus'>,
  timeline: Pick<HTMLElement, 'getClientRects'> | null,
) {
  return (
    page.visibilityState === 'visible' &&
    page.hasFocus() &&
    (timeline?.getClientRects().length ?? 0) > 0
  )
}
