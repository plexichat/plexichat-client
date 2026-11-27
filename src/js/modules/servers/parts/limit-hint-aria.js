/**
 * Server-settings capacity counters ("N / 50 slots used") share one rule: the
 * painted count and the accessible name must never diverge.
 *
 * These spans are retained across emoji/sticker uploads and removals; only
 * their textContent was rewritten, leaving a bare span with no status role,
 * live region or name for assistive tech. Keeping the label in one helper
 * means every update path announces exactly what it paints (WCAG 4.1.3).
 */

/** Accessible name mirroring the painted "N / 50 slots used" text. */
export function limitHintLabel(count, max = 50) {
  return `${count} / ${max} slots used`;
}

/** Paint the count and mirror it into the accessible name in one call. */
export function setLimitHint(el, count, max = 50) {
  if (!el) return;
  const label = limitHintLabel(count, max);
  el.textContent = label;
  el.setAttribute('aria-label', label);
}
