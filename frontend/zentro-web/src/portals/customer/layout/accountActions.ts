/** "Piratheepan Jeyakumaran" → "PJ"; falls back to the e-mail's first letter. */
export function initials(name?: string, email?: string): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length) return words.slice(0, 2).map((word) => word[0]!.toUpperCase()).join('');
  return (email?.[0] ?? 'U').toUpperCase();
}

/**
 * Opens the SwiftDrop Assistant. The floating chatbot listens for `zentro:open-chatbot`; on the Support page it
 * is not mounted (the assistant is inline there), so focus the inline input instead.
 */
export function openAssistant(onSupportPage: boolean) {
  const inline = onSupportPage ? document.querySelector<HTMLInputElement>('[data-assistant-input]') : null;
  if (inline) { window.scrollTo({ top: 0, behavior: 'smooth' }); inline.focus(); return; }
  window.dispatchEvent(new Event('zentro:open-chatbot'));
}
