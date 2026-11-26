/**
 * Focus hand-off for explicit channel/server rail activations.
 *
 * The rail is re-rendered on selection, so leaving focus on the clicked row
 * drops it to <body> and keyboard/screen-reader users lose the conversation
 * context. Keep the policy in a tiny DOM-light module so it is testable with
 * plain object stubs (no happy-dom DOM deep-diff). Background selections --
 * deep links, popstate, auto-select -- pass false and never steal focus.
 */

/** True when `el` is a channel or server rail row the user just activated. */
export function isRailTrigger(el) {
  if (!el || typeof el.classList?.contains !== 'function') return false;
  return el.classList.contains('channel-item') || el.classList.contains('server-item');
}

/**
 * Hand focus to the composer, falling back to the conversation heading.
 * @returns {'composer'|'heading'|null} what received focus, if anything
 */
export function focusAfterChannelSwitch(doc, fromRail = false) {
  if (!fromRail || !doc || typeof doc.getElementById !== 'function') return null;
  const composer = doc.getElementById('message-input');
  if (composer && composer.disabled !== true && typeof composer.focus === 'function') {
    composer.focus({ preventScroll: true });
    return 'composer';
  }
  const heading = doc.getElementById('content-title');
  if (heading && typeof heading.focus === 'function') {
    // The heading is not normally focusable; make it programmatically so the
    // new conversation context is announced when the composer is unavailable.
    if (typeof heading.tabIndex !== 'number' || heading.tabIndex < 0) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    return 'heading';
  }
  return null;
}
