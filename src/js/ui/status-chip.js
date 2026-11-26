/**
 * Status chip component with Saved / Saving / Offline / Sync-failed tones.
 *
 * The chip is a polite live region, so screen readers announce tone changes
 * (e.g. Saving -> Saved) without stealing focus. A decorative dot carries the
 * tone colour while the text label carries the meaning.
 */

export const STATUS_LABELS = Object.freeze({
    saved: 'Saved',
    saving: 'Saving…',
    offline: 'Offline',
    'sync-failed': 'Sync failed',
});

/**
 * @param {object} [options]
 * @param {string} [options.status='saved'] - One of saved / saving / offline / sync-failed.
 * @param {string|null} [options.label=null] - Override the default label.
 * @param {'off'|'polite'|'assertive'} [options.ariaLive='polite'] - Live-region politeness.
 * @returns {HTMLElement & {update: Function, getStatus: Function}}
 */
export function createStatusChip(options = {}) {
    const { status = 'saved', label = null, ariaLive = 'polite' } = options;

    const root = document.createElement('span');
    root.className = 'pcx-status-chip';
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', ariaLive);
    root.setAttribute('aria-atomic', 'true');

    const dot = document.createElement('span');
    dot.className = 'pcx-status-chip-dot';
    dot.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'pcx-status-chip-label';

    root.append(dot, text);

    let currentStatus = 'saved';

    function update(nextStatus, nextLabel = null) {
        const key = Object.prototype.hasOwnProperty.call(STATUS_LABELS, nextStatus) ? nextStatus : 'saved';
        currentStatus = key;
        root.className = `pcx-status-chip pcx-status-chip--${key}`;
        // Only touch the text when it actually changes, so assistive tech does
        // not re-announce an unchanged label on a re-render.
        const nextText = nextLabel != null ? String(nextLabel) : STATUS_LABELS[key];
        if (text.textContent !== nextText) text.textContent = nextText;
    }

    root.update = update;
    root.getStatus = () => currentStatus;
    update(status, label);
    return root;
}
