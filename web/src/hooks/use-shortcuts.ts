import { useEffect, useEffectEvent } from 'react'
import { matchesShortcut, shouldIgnoreShortcut } from '@/lib/keyboard-shortcuts'

type ShortcutMap = Record<string, (event: KeyboardEvent) => void | boolean>

// Returning false leaves the event available to the browser and other handlers.
export function useShortcuts(map: ShortcutMap, enabled = true, scope?: string) {
  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (shouldIgnoreShortcut(event, scope)) return
    for (const [binding, handler] of Object.entries(map)) {
      if (!matchesShortcut(event, binding)) continue
      if (handler(event) !== false) event.preventDefault()
      break
    }
  })
  useEffect(() => {
    if (!enabled) return
    const listener = (event: KeyboardEvent) => handleKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [enabled])
}
