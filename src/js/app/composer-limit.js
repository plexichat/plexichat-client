// Character-limit feedback for the shared message composer.
//
// The composer is the one place a user can paste an arbitrarily large payload
// and only learn it is too long when the server rejects the send. The API
// caps message content at 4000 characters and an account's tier can lower
// that, so the limit is resolved from the tier features (when they arrive)
// and painted next to the send button as the limit approaches. Pure state
// helpers live here so they can be tested without a DOM.

/** Hard API bound for message content (backend MessageCreate max_length). */
export const COMPOSER_HARD_LIMIT = 4000;
/** Show the counter once this many characters remain. */
export const COMPOSER_WARN_REMAINING = 200;

/**
 * Coerce one limit value. Missing, non-finite, zero/negative (including the
 * tier's -1 "unlimited") fall back to the hard API bound; anything above the
 * API bound is clamped to it.
 * @param {*} value
 * @returns {number}
 */
export function normalizeComposerLimit(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return COMPOSER_HARD_LIMIT;
  return Math.min(Math.floor(n), COMPOSER_HARD_LIMIT);
}

/**
 * Smallest applicable limit: tier limit, then the user's own messaging
 * setting, never above the hard API bound.
 * @param {{tierLimit?: *, userLimit?: *}} [limits]
 * @returns {number}
 */
export function resolveComposerLimit({ tierLimit, userLimit } = {}) {
  let limit = COMPOSER_HARD_LIMIT;
  for (const raw of [tierLimit, userLimit]) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) limit = Math.min(limit, Math.floor(n));
  }
  return limit;
}

/**
 * Describe the composer value against a limit.
 * @param {*} raw
 * @param {number} [limit]
 * @returns {{length:number, limit:number, remaining:number, level:'ok'|'near'|'over', visible:boolean}}
 */
export function composerLimitState(raw, limit = COMPOSER_HARD_LIMIT) {
  const max = normalizeComposerLimit(limit);
  const length = String(raw ?? '').length;
  const remaining = max - length;
  // Keep the warning band proportionate for low (test/tier) limits: 200
  // remaining is 5% of the API bound but would swallow a 100-char limit.
  const warn = Math.min(COMPOSER_WARN_REMAINING, Math.max(1, Math.floor(max / 10)));
  const level =
    remaining < 0 ? 'over' : remaining <= warn ? 'near' : 'ok';
  return { length, limit: max, remaining, level, visible: level !== 'ok' };
}

/**
 * Compact visible counter; empty until the limit approaches.
 * @param {ReturnType<typeof composerLimitState>} state
 * @returns {string}
 */
export function composerCounterText(state) {
  if (!state?.visible) return '';
  if (state.level === 'over') return `${Math.abs(state.remaining)} over`;
  return `${state.remaining} left`;
}

/**
 * Accessible name mirroring the visible counter.
 * @param {ReturnType<typeof composerLimitState>} state
 * @returns {string}
 */
export function composerCounterLabel(state) {
  if (!state?.visible) return '';
  const used = `${state.length} of ${state.limit} characters used`;
  if (state.level === 'over') {
    return `${used}, ${Math.abs(state.remaining)} over the limit`;
  }
  return `${used}, ${state.remaining} remaining`;
}

/**
 * One-shot message for a blocked send; empty while the value is in bounds.
 * @param {ReturnType<typeof composerLimitState>} state
 * @returns {string}
 */
export function composerLimitError(state) {
  if (!state || state.level !== 'over') return '';
  const over = Math.abs(state.remaining);
  return `Message is ${over} character${over === 1 ? '' : 's'} over the ${state.limit}-character limit.`;
}

/**
 * Wire the counter and the over-limit send guard onto the static composer.
 * Call once per document; returns null when the composer is not mounted.
 *
 * @param {{document?: Document, tierLimit?: *, userLimit?: *}} [options]
 * @returns {null|{sync:Function, getLimit:Function, counter:Element, input:Element}}
 */
export function installComposerLimit(options = {}) {
  const doc =
    options.document || (typeof document !== 'undefined' ? document : null);
  const input = doc?.getElementById?.('message-input');
  const form = doc?.getElementById?.('message-form');
  if (!doc || !input || !form) return null;

  const sendBtn = form.querySelector('button[type="submit"], .send-btn');
  const toolbar =
    form.querySelector('.composer-tools-right') ||
    form.querySelector('.composer-toolbar');

  let counter = doc.getElementById('composer-char-count');
  if (!counter) {
    counter = doc.createElement('span');
    counter.id = 'composer-char-count';
    counter.className = 'composer-char-count';
    counter.setAttribute('role', 'status');
    // Matches the other character counters in the client (feedback, VCS,
    // PlexiScribe): the retained node carries a synced accessible name but
    // does not announce every keystroke. The blocked submit announces once.
    counter.setAttribute('aria-live', 'off');
    counter.setAttribute('aria-atomic', 'true');
    counter.hidden = true;
    if (toolbar && sendBtn && sendBtn.parentNode === toolbar) {
      toolbar.insertBefore(counter, sendBtn);
    } else if (toolbar) {
      toolbar.appendChild(counter);
    } else {
      input.parentNode?.insertBefore(counter, input.nextSibling);
    }
  }

  let limit = resolveComposerLimit({
    tierLimit: options.tierLimit,
    userLimit: options.userLimit,
  });
  // True only while this module is the reason the send button is disabled, so
  // it never re-enables a button another state (in-flight send) disabled.
  let limitDisabled = false;

  function sync() {
    const state = composerLimitState(input.value, limit);
    const text = composerCounterText(state);
    counter.hidden = !state.visible;
    counter.textContent = text;
    if (text) counter.setAttribute('aria-label', composerCounterLabel(state));
    else counter.removeAttribute('aria-label');
    counter.classList.toggle('near', state.level === 'near');
    counter.classList.toggle('over', state.level === 'over');
    input.setAttribute(
      'data-composer-over-limit',
      state.level === 'over' ? 'true' : 'false',
    );
    if (state.level === 'over') input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');

    if (!sendBtn) return;
    const busy = sendBtn.getAttribute('aria-busy') === 'true';
    if (state.level === 'over' && !busy) {
      if (!sendBtn.disabled) {
        sendBtn.disabled = true;
        limitDisabled = true;
      }
    } else if (state.level !== 'over' && limitDisabled) {
      sendBtn.disabled = false;
      limitDisabled = false;
    }
  }

  // Block the send before the form handler can start a request. Capture on
  // the document so registration order relative to the composer listener
  // does not matter; Enter goes through requestSubmit() to the same event.
  doc.addEventListener(
    'submit',
    (event) => {
      if (event.target !== form) return;
      if (String(input.value ?? '').length <= limit) return;
      event.preventDefault();
      event.stopImmediatePropagation?.();
      sync();
      const message = composerLimitError(composerLimitState(input.value, limit));
      if (message) globalThis.showToast?.(message, 'error');
      input.focus?.();
    },
    true,
  );

  // `input` covers typing and paste, but programmatic writes (draft restore,
  // edit start/cancel, toolbar inserts) emit no input event. The composer
  // already dispatches `composer:resize` for those, and focus/change catch
  // the rest.
  input.addEventListener('input', sync);
  input.addEventListener('change', sync);
  input.addEventListener('focus', sync);
  input.addEventListener('keyup', sync);
  input.addEventListener('composer:resize', sync);
  for (const type of ['paste', 'cut', 'drop']) {
    input.addEventListener(type, () => {
      // Resolve the timer through the window bridge: a bare `setTimeout`
      // guard is invisible to the global-guard ratchet and silently skips
      // the refresh when no bridge assigns it.
      if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        window.setTimeout(sync, 0);
      }
    });
  }

  // setComposerBusy toggles disabled/aria-busy around an in-flight send and
  // clears the box on success without an input event; follow those attribute
  // flips so the counter never keeps describing the sent text.
  if (sendBtn && typeof MutationObserver === 'function') {
    new MutationObserver(sync).observe(sendBtn, {
      attributes: true,
      attributeFilter: ['aria-busy', 'disabled'],
    });
  }

  // The tier limit arrives with the features request; until then the hard API
  // bound still guards the send. Same cached endpoint the attachment button
  // uses, so this does not add a round trip.
  if (options.tierLimit === undefined) {
    try {
      const api =
        globalThis.PlexiAPI ||
        (typeof window !== 'undefined' ? window.PlexiAPI : null);
      api
        ?.getMyFeatures?.()
        ?.then?.((features) => {
          if (!features || features.error) return;
          limit = resolveComposerLimit({
            tierLimit: features.tier_limits?.max_message_length,
            userLimit: options.userLimit,
          });
          sync();
        })
        ?.catch?.(() => {});
    } catch {
      // A missing/stubbed API must never break composer setup.
    }
  }

  sync();
  return { sync, getLimit: () => limit, counter, input };
}
