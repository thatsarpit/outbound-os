const editingControl = 'input,textarea,select,[role="textbox"],[role="combobox"],[contenteditable]:not([contenteditable="false"])'
const overlay = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]'

export function shouldIgnoreShortcut(event: KeyboardEvent, scope?: string) {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.keyCode === 229 ||
      event.getModifierState('AltGraph')) return true

  const target = event.target instanceof Element ? event.target : null
  const active = document.activeElement
  if (event.composedPath().some(node => node instanceof Element && node.matches(editingControl)) ||
      target?.closest(editingControl) || active?.closest(editingControl)) return true

  if (scope) return !target?.closest(scope) && !active?.closest(scope)
  return Boolean(target?.closest(overlay) || active?.closest(overlay))
}

export function matchesShortcut(event: KeyboardEvent, binding: string) {
  const parts = binding.toLowerCase().split('+')
  const key = parts.pop()
  const mac = /Mac|iPod|iPhone|iPad/.test(navigator.platform)
  return event.key.toLowerCase() === key &&
    event.metaKey === (parts.includes('meta') || (mac && parts.includes('mod'))) &&
    event.ctrlKey === (parts.includes('ctrl') || (!mac && parts.includes('mod'))) &&
    event.shiftKey === parts.includes('shift') &&
    event.altKey === parts.includes('alt')
}
