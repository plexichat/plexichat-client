/**
 * Shared manual-dismissal plumbing for the four toast surfaces.
 *
 * One document-level Escape listener serves ui/toast.js, ui/toast-center.js,
 * ui/toast-manager.js and settings/utils.js. Escape dismisses the newest
 * still-visible toast only. Modals own Escape: when a dialog is open this
 * handler does nothing, so the modal's own handler closes it first. Nothing
 * here moves or traps focus, and no auto-dismiss timer or live-region role is
 * altered.
 */
const active = [];
const installed = new WeakSet();

function isHidden(el) {
    return !el || el.hasAttribute('hidden') || el.classList.contains('hidden')
        || el.classList.contains('is-hidden') || el.getAttribute('aria-hidden') === 'true';
}

function hasOpenModal(doc) {
    for (const modal of doc.querySelectorAll('.modal, .pcx-dialog, .pcx-palette')) {
        if (!isHidden(modal)) return true;
    }
    for (const dialog of doc.querySelectorAll('[role="dialog"][aria-modal="true"]')) {
        if (!isHidden(dialog)) return true;
    }
    return false;
}

function onKeydown(event) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    // UX-53: a toast action (Retry / Undo / View) owns its keydown. This
    // capture-phase handler must not consume Escape that started on the
    // action button: dismissing here removes the focused control and
    // swallows its keydown. Escape elsewhere still dismisses as before.
    const target = event.target;
    if (target && typeof target.classList !== 'undefined'
        && typeof target.classList.contains === 'function'
        && target.classList.contains('pcx-toast-action')) return;
    const doc = event.currentTarget;
    if (!doc || hasOpenModal(doc)) return;
    for (let i = active.length - 1; i >= 0; i -= 1) {
        const entry = active[i];
        const el = entry.element;
        if (!el.isConnected || el.classList.contains('is-leaving')
            || el.getAttribute('aria-hidden') === 'true' || el.style.opacity === '0') {
            active.splice(i, 1);
            continue;
        }
        active.splice(i, 1);
        entry.dismiss();
        return;
    }
}

function install(doc) {
    if (installed.has(doc)) return;
    installed.add(doc);
    // Capture phase keeps the modal check ahead of modal bubble handlers;
    // an open modal makes this handler a no-op for that Escape press.
    doc.addEventListener('keydown', onKeydown, true);
}

if (typeof document !== 'undefined') install(document);

export function unregisterDismissibleToast(element) {
    for (let i = active.length - 1; i >= 0; i -= 1) {
        if (active[i].element === element) active.splice(i, 1);
    }
}

/**
 * Add the shared close button to `element` and register the toast for Escape.
 * The button has no text node (its glyph is CSS-only), so a toast's
 * `textContent` stays exactly its message and the accessible name comes from
 * `aria-label` alone.
 */
export function attachDismissControl(element, dismiss) {
    const doc = element.ownerDocument;
    install(doc);
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'pcx-toast-close';
    button.setAttribute('aria-label', 'Dismiss notification');
    button.addEventListener('click', () => {
        unregisterDismissibleToast(element);
        dismiss();
    });
    element.appendChild(button);
    active.push({ element, dismiss });
    // Long sessions: forget entries whose nodes have already been removed.
    if (active.length > 64) {
        for (let i = active.length - 1; i >= 0; i -= 1) {
            if (!active[i].element.isConnected) active.splice(i, 1);
        }
    }
    return button;
}
