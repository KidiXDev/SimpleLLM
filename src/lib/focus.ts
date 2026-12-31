const FOCUSABLE = 'input, textarea, select, button, a[href], [tabindex="0"]'

export function focusModal(event: Event) {
  const modal = event.currentTarget as HTMLElement
  if (modal.querySelector(FOCUSABLE)?.matches('input, textarea')) return
  event.preventDefault()
  modal.focus({ preventScroll: true })
}
